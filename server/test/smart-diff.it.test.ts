import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { SmartDiff } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed, DEFAULT_WORKSPACE_NAME } from '../src/db/seed.js';
import { SEED_PR_FILES, SEED_FINDINGS } from '../src/db/seed-demo-pr.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient, MockSecretsProvider } from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[smart-diff] Docker not available — skipping integration tests.');
}

const config = () =>
  loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv);

/**
 * Smart Diff against real Postgres: seeded PR #482 grouping + finding lines,
 * workspace scoping, the latest-review-per-agent / dismissed rule (R2, D3, D4)
 * and the seed refresh from the pre-HW03 state (D18). No real keys: secrets,
 * GitHub and git are mocks; the route makes no LLM call at all.
 */
d('smart diff (Testcontainers pg)', () => {
  let pg: PgFixture;
  let ownWs: string;
  let otherWs: string;
  let seededPrId: string;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let seq = 0;

  const db = () => pg.handle.db;

  async function makePr(workspaceId: string, files: Array<{ path: string; additions?: number; deletions?: number }>) {
    const name = `sd-repo-${seq++}`;
    const [repo] = await db()
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await db()
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 1,
        title: 'sd',
        author: 'dev',
        branch: 'feat/sd',
        base: 'main',
        headSha: 'deadbeef',
        additions: 0,
        deletions: 0,
        filesCount: files.length,
        status: 'needs_review',
      })
      .returning();
    if (files.length > 0) {
      await db()
        .insert(t.prFiles)
        .values(files.map((f) => ({ prId: pr!.id, path: f.path, additions: f.additions ?? 1, deletions: f.deletions ?? 0 })));
    }
    return pr!;
  }

  async function addReview(
    workspaceId: string,
    prId: string,
    agentId: string | null,
    createdAt: Date,
    findings: Array<{ file: string; startLine: number; dismissed?: boolean }>,
  ) {
    const [review] = await db()
      .insert(t.reviews)
      .values({ workspaceId, prId, agentId, kind: 'review', createdAt })
      .returning();
    if (findings.length > 0) {
      await db()
        .insert(t.findings)
        .values(
          findings.map((f) => ({
            reviewId: review!.id,
            file: f.file,
            startLine: f.startLine,
            endLine: f.startLine,
            severity: 'WARNING',
            category: 'bug',
            title: `t-${f.file}-${f.startLine}`,
            rationale: 'r',
            confidence: 0.5,
            dismissedAt: f.dismissed ? new Date() : null,
          })),
        );
    }
    return review!;
  }

  const get = async (prId: string) => {
    const res = await app.inject({ method: 'GET', url: `/pulls/${prId}/smart-diff` });
    return { status: res.statusCode, json: res.json() };
  };
  const linesOf = (sd: SmartDiff) =>
    Object.fromEntries(sd.groups.flatMap((g) => g.files).map((f) => [f.path, f.finding_lines]));

  beforeAll(async () => {
    pg = await startPg();
    await seed(db());
    const [ws] = await db().select().from(t.workspaces).where(eq(t.workspaces.name, DEFAULT_WORKSPACE_NAME));
    ownWs = ws!.id;
    const [other] = await db().insert(t.workspaces).values({ name: 'sd-other-tenant' }).returning();
    otherWs = other!.id;
    const [seeded] = await db()
      .select()
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.workspaceId, ownWs), eq(t.pullRequests.number, 482)));
    seededPrId = seeded!.id;
    app = await buildApp({
      config: config(),
      db: db(),
      overrides: {
        secrets: new MockSecretsProvider(),
        git: new MockGitClient(),
        github: new MockGitHubClient(),
      },
    });
  });

  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  it('seeded PR #482: 5 groups in ROLE_ORDER, finding lines from the seed review, total_lines 174', async () => {
    const { status, json } = await get(seededPrId);
    expect(status).toBe(200);
    const sd = SmartDiff.parse(json);
    expect(sd.groups.map((g) => g.role)).toEqual(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
    expect(sd.groups.reduce((n, g) => n + g.files.length, 0)).toBe(9);
    expect(sd.groups[0]!.files.map((f) => f.path).sort()).toEqual(
      [
        'src/api/public/webhooks.ts',
        'src/api/users.ts',
        'src/config.ts',
        'src/middleware/ratelimit.ts',
      ].sort(),
    );
    const lines = linesOf(sd);
    expect(lines['src/config.ts']).toEqual([12]);
    expect(lines['src/api/users.ts']).toEqual([45]);
    expect(lines['src/middleware/ratelimit.ts']).toEqual([18]);
    expect(lines['src/api/public/webhooks.ts']).toEqual([88]);
    expect(sd.split_suggestion).toEqual({ too_big: false, total_lines: 174, proposed_splits: [] });
  });

  it('workspace scoping: another workspace gets 404 for the PR; unknown id 404; bad uuid 422', async () => {
    const foreign = await makePr(otherWs, [{ path: 'src/a.ts' }]);
    expect((await get(foreign.id)).status).toBe(404);
    expect((await get('00000000-0000-4000-8000-000000000000')).status).toBe(404);
    expect((await get('not-a-uuid')).status).toBe(422);
  });

  it('latest review per agent: a newer review replaces the older one lines for that agent', async () => {
    const pr = await makePr(ownWs, [{ path: 'src/a.ts' }, { path: 'src/b.ts' }]);
    const agent = crypto.randomUUID();
    await addReview(ownWs, pr.id, agent, new Date('2026-12-01T10:00:00Z'), [{ file: 'src/a.ts', startLine: 3 }]);
    expect(linesOf(SmartDiff.parse((await get(pr.id)).json))['src/a.ts']).toEqual([3]);

    await addReview(ownWs, pr.id, agent, new Date('2026-12-02T10:00:00Z'), [{ file: 'src/b.ts', startLine: 9 }]);
    const lines = linesOf(SmartDiff.parse((await get(pr.id)).json));
    expect(lines['src/a.ts']).toEqual([]);
    expect(lines['src/b.ts']).toEqual([9]);
  });

  it('different agents are both kept; lines are sorted and unique', async () => {
    const pr = await makePr(ownWs, [{ path: 'src/a.ts' }]);
    await addReview(ownWs, pr.id, crypto.randomUUID(), new Date('2026-12-01T10:00:00Z'), [
      { file: 'src/a.ts', startLine: 20 },
      { file: 'src/a.ts', startLine: 5 },
    ]);
    await addReview(ownWs, pr.id, crypto.randomUUID(), new Date('2026-12-01T11:00:00Z'), [
      { file: 'src/a.ts', startLine: 5 },
    ]);
    expect(linesOf(SmartDiff.parse((await get(pr.id)).json))['src/a.ts']).toEqual([5, 20]);
  });

  it('dismissed findings and findings on paths outside pr_files are ignored', async () => {
    const pr = await makePr(ownWs, [{ path: 'src/a.ts' }]);
    await addReview(ownWs, pr.id, crypto.randomUUID(), new Date('2026-12-01T10:00:00Z'), [
      { file: 'src/a.ts', startLine: 1, dismissed: true },
      { file: 'src/a.ts', startLine: 2 },
      { file: 'src/ghost.ts', startLine: 7 },
    ]);
    const sd = SmartDiff.parse((await get(pr.id)).json);
    expect(linesOf(sd)).toEqual({ 'src/a.ts': [2] });
  });

  it('seed refresh: pre-HW03 state is upgraded in place, then re-seeding is idempotent', async () => {
    // Back to the old demo: 4 files with null patches, only the 2 original findings.
    await db().delete(t.prFiles).where(eq(t.prFiles.prId, seededPrId));
    await db().insert(t.prFiles).values(
      ['src/config.ts', 'src/api/users.ts', 'src/middleware/ratelimit.ts', 'src/api/public/webhooks.ts'].map((path) => ({
        prId: seededPrId,
        path,
        additions: 1,
        deletions: 0,
        patch: null,
      })),
    );
    await db().update(t.pullRequests).set({ additions: 4, deletions: 0, filesCount: 4 }).where(eq(t.pullRequests.id, seededPrId));
    const [review] = await db()
      .select()
      .from(t.reviews)
      .where(and(eq(t.reviews.prId, seededPrId), eq(t.reviews.model, 'seed')));
    const newTitles = SEED_FINDINGS.slice(2).map((f) => f.title);
    for (const title of newTitles) {
      await db().delete(t.findings).where(and(eq(t.findings.reviewId, review!.id), eq(t.findings.title, title)));
    }
    expect(await db().select().from(t.findings).where(eq(t.findings.reviewId, review!.id))).toHaveLength(2);

    const check = async () => {
      const files = await db().select().from(t.prFiles).where(eq(t.prFiles.prId, seededPrId));
      expect(files).toHaveLength(SEED_PR_FILES.length);
      expect(files.every((f) => f.patch != null && f.patch.length > 0)).toBe(true);
      const found = await db().select().from(t.findings).where(eq(t.findings.reviewId, review!.id));
      expect(found.map((f) => f.title).sort()).toEqual(SEED_FINDINGS.map((f) => f.title).sort());
      const [pr] = await db().select().from(t.pullRequests).where(eq(t.pullRequests.id, seededPrId));
      expect(pr).toMatchObject({ additions: 166, deletions: 8, filesCount: 9 });
    };

    await seed(db());
    await check();
    await seed(db());
    await check();

    const sd = SmartDiff.parse((await get(seededPrId)).json);
    expect(linesOf(sd)['src/api/public/webhooks.ts']).toEqual([88]);
    expect(sd.split_suggestion.total_lines).toBe(174);
  });
});
