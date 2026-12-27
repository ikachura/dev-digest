import 'dotenv/config';
import { createDb, type Db } from './client.js';
import * as t from './schema.js';
import { asc, eq, and, isNull } from 'drizzle-orm';
import {
  GENERAL_REVIEWER_PROMPT,
  SECURITY_REVIEWER_PROMPT,
  PERFORMANCE_REVIEWER_PROMPT,
} from './seed-prompts.js';
import { computeIntentInputHash } from '../modules/intent/input-hash.domain.js';
import {
  SEED_PR_FILES,
  SEED_FINDINGS,
  SEED_PR_ADDITIONS,
  SEED_PR_DELETIONS,
} from './seed-demo-pr.js';
import { EVAL_SEED_CASES } from './seed-eval-cases.js';
import { EVAL_LIMITS } from '../vendor/shared/eval-rules.js';

/**
 * Demo PR #482 inputs. Shared by the PR insert and the seeded intent's
 * `input_hash` so GET /intent sees a matching hash and serves the seeded row
 * as fresh (no LLM call — e2e has no key). Keep both uses on these consts.
 */
const SEED_PR_TITLE = 'Add rate limiting to public API endpoints';
const SEED_PR_BODY =
  'Add rate limiting to public API endpoints to prevent abuse from unauthenticated clients.';
const SEED_PR_BRANCH = 'feat/rate-limit-public';
const SEED_PR_HEAD_SHA = 'a1b2c3d4e5f6';

/** Default provider/model for the built-in reviewer agents. */
const DEFAULT_PROVIDER = 'openrouter' as const;
const DEFAULT_MODEL = 'deepseek/deepseek-v4-flash';

/**
 * Seed the starter's demo data. Idempotent: re-running upserts the default
 * workspace/user and the demo fixtures.
 *
 * Seeds: default workspace + system user + membership, default settings,
 * demo repo (acme/payments-api), PR #482 with files/commits, a sample review
 * with a few findings, and the three built-in agents (General + Security +
 * Performance), all on the default openrouter/deepseek-v4-flash provider+model,
 * and the curated eval cases of General Reviewer.
 *
 * Later milestones populate the other tables (skills, conventions, memory, …) once
 * their features are built — they start empty here.
 */

export const DEFAULT_WORKSPACE_NAME = 'default';
export const SYSTEM_USER_EMAIL = 'you@local';

export async function seed(db: Db): Promise<{ workspaceId: string; userId: string }> {
  // ---- workspace + user (no-auth defaults) ----
  let [ws] = await db
    .select()
    .from(t.workspaces)
    .where(eq(t.workspaces.name, DEFAULT_WORKSPACE_NAME));
  if (!ws) {
    [ws] = await db
      .insert(t.workspaces)
      .values({ name: DEFAULT_WORKSPACE_NAME })
      .returning();
  }
  const workspaceId = ws!.id;

  let [user] = await db.select().from(t.users).where(eq(t.users.email, SYSTEM_USER_EMAIL));
  if (!user) {
    [user] = await db
      .insert(t.users)
      .values({ email: SYSTEM_USER_EMAIL, name: 'You' })
      .returning();
  }
  const userId = user!.id;

  await db
    .insert(t.workspaceMembers)
    .values({ workspaceId, userId, role: 'owner' })
    .onConflictDoNothing();

  // ---- default settings ----
  const defaultSettings: Record<string, unknown> = {
    polling_interval_min: 5,
    theme: 'dark',
    density: 'regular',
    sync_to_folder: true,
  };
  for (const [key, value] of Object.entries(defaultSettings)) {
    await db
      .insert(t.settings)
      .values({ workspaceId, userId, key, value })
      .onConflictDoNothing();
  }

  // ---- demo repo (acme/payments-api) ----
  let [repo] = await db
    .select()
    .from(t.repos)
    .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.fullName, 'acme/payments-api')));
  if (!repo) {
    [repo] = await db
      .insert(t.repos)
      .values({
        workspaceId,
        owner: 'acme',
        name: 'payments-api',
        fullName: 'acme/payments-api',
        defaultBranch: 'main',
        clonePath: null,
        createdBy: userId,
      })
      .returning();
  }
  const repoId = repo!.id;

  // ---- PR #482 (rate limiting) ----
  let [pr] = await db
    .select()
    .from(t.pullRequests)
    .where(and(eq(t.pullRequests.repoId, repoId), eq(t.pullRequests.number, 482)));
  if (!pr) {
    [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId,
        number: 482,
        title: SEED_PR_TITLE,
        author: 'marisa.koch',
        branch: SEED_PR_BRANCH,
        base: 'main',
        headSha: SEED_PR_HEAD_SHA,
        additions: SEED_PR_ADDITIONS,
        deletions: SEED_PR_DELETIONS,
        filesCount: SEED_PR_FILES.length,
        status: 'needs_review',
        body: SEED_PR_BODY,
      })
      .returning();

    // pr_files + findings are written/refreshed below, outside `if (!pr)`.

    // pr_commits
    await db.insert(t.prCommits).values({
      prId: pr!.id,
      sha: 'a1b2c3d4e5f6',
      message: 'Add token-bucket rate limiter',
      author: 'marisa.koch',
    });

    // a sample review (findings are inserted below) so the PR shows results before the first run
    await db
      .insert(t.reviews)
      .values({
        workspaceId,
        prId: pr!.id,
        kind: 'review',
        verdict: 'request_changes',
        summary:
          'Solid middleware approach, but a Stripe secret key is committed in plaintext and the user-list endpoint introduces an N+1 query under the new limiter.',
        score: 61,
        model: 'seed',
      });
  }

  // ---- PR #482 files + findings (refresh) ----
  // Outside `if (!pr)` so a DB seeded with the old 4-file/no-patch demo is
  // upgraded in place. Files are rewritten only when the stored (path, patch)
  // set differs; findings are added per missing title on the seed review.
  const storedFiles = await db.select().from(t.prFiles).where(eq(t.prFiles.prId, pr!.id));
  const fileKey = (f: { path: string; patch: string | null }) => `${f.path}\u0000${f.patch ?? ''}`;
  const wanted = new Set(SEED_PR_FILES.map(fileKey));
  const stored = new Set(storedFiles.map(fileKey));
  const filesDiffer =
    storedFiles.length !== SEED_PR_FILES.length ||
    [...wanted].some((k) => !stored.has(k));
  if (filesDiffer) {
    await db.delete(t.prFiles).where(eq(t.prFiles.prId, pr!.id));
    await db.insert(t.prFiles).values(SEED_PR_FILES.map((f) => ({ prId: pr!.id, ...f })));
  }
  if (
    pr!.additions !== SEED_PR_ADDITIONS ||
    pr!.deletions !== SEED_PR_DELETIONS ||
    pr!.filesCount !== SEED_PR_FILES.length
  ) {
    await db
      .update(t.pullRequests)
      .set({
        additions: SEED_PR_ADDITIONS,
        deletions: SEED_PR_DELETIONS,
        filesCount: SEED_PR_FILES.length,
      })
      .where(eq(t.pullRequests.id, pr!.id));
  }

  // A seed review the user deleted is not recreated.
  const [seedReview] = await db
    .select()
    .from(t.reviews)
    .where(
      and(
        eq(t.reviews.prId, pr!.id),
        eq(t.reviews.kind, 'review'),
        eq(t.reviews.model, 'seed'),
        isNull(t.reviews.agentId),
      ),
    );
  if (seedReview) {
    const existingFindings = await db
      .select({ title: t.findings.title })
      .from(t.findings)
      .where(eq(t.findings.reviewId, seedReview.id));
    const have = new Set(existingFindings.map((f) => f.title));
    const missing = SEED_FINDINGS.filter((f) => !have.has(f.title));
    if (missing.length > 0) {
      await db
        .insert(t.findings)
        .values(missing.map((f) => ({ reviewId: seedReview.id, ...f })));
    }
  }

  // ---- PR #482 intent (M3) ----
  // Outside `if (!pr)` so a DB seeded before M3 gains the row too; the PK on
  // pr_id + onConflictDoNothing keeps re-runs idempotent and never overwrites
  // a recomputed intent.
  await db
    .insert(t.prIntent)
    .values({
      prId: pr!.id,
      intent: 'Protect public endpoints from abuse by adding per-key rate limiting.',
      inScope: [
        'Token-bucket rate limiter middleware',
        '429 responses with a Retry-After header',
        'Per-key rate-limit config',
      ],
      outOfScope: ['Auth changes', 'Billing / quotas'],
      riskAreas: [
        { label: 'Auth surface', kind: 'auth' },
        { label: 'New dependency: ioredis', kind: 'dependency' },
        { label: 'Redis round-trip per request', kind: 'performance' },
      ],
      basis: 'stated',
      confidence: 'high',
      unexplainedFiles: ['src/api/users.ts'],
      sources: [
        {
          kind: 'description',
          ref: 'description',
          status: 'used',
          chars: SEED_PR_BODY.length,
          via: 'db',
        },
      ],
      inputHash: computeIntentInputHash({
        title: SEED_PR_TITLE,
        body: SEED_PR_BODY,
        branch: SEED_PR_BRANCH,
        headSha: SEED_PR_HEAD_SHA,
        links: [],
      }),
      model: 'seed',
      provider: null,
      costUsd: null,
    })
    .onConflictDoNothing({ target: t.prIntent.prId });

  // ---- built-in agents (the three starter presets) ----
  // Prompt bodies live in ./seed-prompts.ts (mirrored in docs/agent-prompts/*.md).
  const seedAgents: Array<typeof t.agents.$inferInsert> = [
    {
      workspaceId,
      name: 'General Reviewer',
      description: 'Reviews a PR diff for bugs, correctness, and clarity.',
      provider: DEFAULT_PROVIDER,
      model: DEFAULT_MODEL,
      systemPrompt: GENERAL_REVIEWER_PROMPT,
      enabled: true,
      version: 1,
      createdBy: userId,
    },
    {
      workspaceId,
      name: 'Security Reviewer',
      description: 'Flags secrets, injection, SSRF and the lethal trifecta before merge.',
      provider: DEFAULT_PROVIDER,
      model: DEFAULT_MODEL,
      systemPrompt: SECURITY_REVIEWER_PROMPT,
      enabled: true,
      version: 1,
      createdBy: userId,
    },
    {
      workspaceId,
      name: 'Performance Reviewer',
      description: 'Catches N+1 queries, missing indexes, and hot-path allocations.',
      provider: DEFAULT_PROVIDER,
      model: DEFAULT_MODEL,
      systemPrompt: PERFORMANCE_REVIEWER_PROMPT,
      enabled: true,
      version: 1,
      createdBy: userId,
    },
  ];
  for (const a of seedAgents) {
    const [existing] = await db
      .select()
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.name, a.name)));
    if (!existing) await db.insert(t.agents).values(a);
  }

  await seedEvalCases(db, workspaceId);

  return { workspaceId, userId };
}

/**
 * Curated eval cases of General Reviewer (SPEC-11 AC-67): adds the missing ones by their fixed
 * id and never changes a case that exists. Stops at the limit of cases per agent.
 */
async function seedEvalCases(db: Db, workspaceId: string): Promise<void> {
  const [agent] = await db
    .select({ id: t.agents.id })
    .from(t.agents)
    .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.name, 'General Reviewer')))
    .orderBy(asc(t.agents.createdAt), asc(t.agents.id))
    .limit(1);
  if (!agent) return;

  const existing = await db
    .select({ id: t.evalCases.id })
    .from(t.evalCases)
    .where(eq(t.evalCases.agentId, agent.id));
  const have = new Set(existing.map((c) => c.id));
  const missing = EVAL_SEED_CASES.filter((c) => !have.has(c.id)).slice(
    0,
    Math.max(0, EVAL_LIMITS.cases - existing.length),
  );
  if (missing.length === 0) return;
  await db
    .insert(t.evalCases)
    .values(
      missing.map((c) => ({
        id: c.id,
        workspaceId,
        agentId: agent.id,
        name: c.name,
        inputDiff: c.input_diff,
        inputMeta: c.input_meta,
        expectedOutput: c.expected_output,
        notes: c.notes,
      })),
    )
    .onConflictDoNothing({ target: t.evalCases.id });
}

// CLI entrypoint
if (import.meta.url === `file://${process.argv[1]}`) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is required');
    process.exit(1);
  }
  const handle = createDb(url);
  seed(handle.db)
    .then(async (r) => {
      console.log('✓ seeded', r);
      await handle.close();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('✗ seed failed:', err);
      await handle.close();
      process.exit(1);
    });
}
