import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns, waitForRunTrace } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { backfillEstimatedCosts } from '../src/db/backfill-costs.js';
import {
  MockLLMProvider,
  MockEmbedder,
  MockGitClient,
  MockGitHubClient,
  MockSecretsProvider,
} from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import { eq } from 'drizzle-orm';
import type { Review } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

/**
 * A unified diff touching src/config.ts (line 11 added) so grounding can keep a
 * finding on line 11 and drop one on line 999 / a non-existent file.
 */
const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  stripeKey: "sk_live_xxx",
   redisUrl: x,`;

/** A Review fixture: one valid finding (line 11), one hallucinated (line 999). */
const REVIEW_FIXTURE: Review = {
  verdict: 'request_changes',
  summary: 'Hardcoded Stripe secret introduced.',
  score: 42,
  findings: [
    {
      id: 'f-valid',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Hardcoded Stripe secret key',
      file: 'src/config.ts',
      start_line: 11,
      end_line: 11,
      rationale: 'A live Stripe key is committed in source.',
      suggestion: 'Move the key to an environment variable.',
      confidence: 0.95,
      kind: 'finding',
    },
    {
      id: 'f-halluc',
      severity: 'WARNING',
      category: 'bug',
      title: 'Phantom finding on a line not in the diff',
      file: 'src/config.ts',
      start_line: 999,
      end_line: 999,
      rationale: 'This line does not exist in the diff.',
      confidence: 0.5,
      kind: 'finding',
    },
  ],
};

let repoSeq = 0;
async function setupRepoAndPr(db: PgFixture['handle']['db'], workspaceId: string) {
  const name = `payments-api-${repoSeq++}`;
  const [repo] = await db
    .insert(t.repos)
    .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
    .returning();
  const [pr] = await db
    .insert(t.pullRequests)
    .values({
      workspaceId,
      repoId: repo!.id,
      number: 482,
      title: 'Add rate limiting',
      author: 'marisa.koch',
      branch: 'feat/rl',
      base: 'main',
      headSha: 'a1b2c3d4',
      additions: 1,
      deletions: 0,
      filesCount: 1,
      status: 'needs_review',
      body: 'Add rate limiting. Closes #471.',
    })
    .returning();
  // persist the patch so the reviewer can reconstruct a diff (MockGit also returns one)
  await db.insert(t.prFiles).values({
    prId: pr!.id,
    path: 'src/config.ts',
    additions: 1,
    deletions: 0,
    patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,',
  });
  return { repo: repo!, pr: pr! };
}

d('A2 reviews + agents (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  /**
   * Hermetic: empty secrets (never reads ~/.devdigest/secrets.json, so no real
   * OpenRouter price lookups) and a mock GitHub (the intent pre-work resolves
   * the "Closes #471" link). The intent model (openrouter) has no key → the run
   * logs "intent unavailable" and continues, with no network call.
   */
  function appWith(structured: unknown, provider: 'openai' | 'anthropic' = 'openai') {
    return buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        secrets: new MockSecretsProvider(),
        github: new MockGitHubClient(),
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        llm: {
          [provider]: new MockLLMProvider(provider, { structured }),
        },
      },
    });
  }

  it('agents CRUD', async () => {
    const app = await appWith(REVIEW_FIXTURE);

    const created = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: {
        name: 'Test Reviewer',
        provider: 'openai',
        model: 'gpt-4.1',
        system_prompt: 'You are a reviewer.',
      },
    });
    expect(created.statusCode).toBe(201);
    const agent = created.json();
    expect(agent.version).toBe(1);

    const list = (await app.inject({ method: 'GET', url: '/agents' })).json();
    expect(list.some((a: { id: string }) => a.id === agent.id)).toBe(true);

    // a config change bumps version
    const updated = (
      await app.inject({
        method: 'PUT',
        url: `/agents/${agent.id}`,
        payload: { system_prompt: 'Updated prompt.' },
      })
    ).json();
    expect(updated.version).toBe(2);

    await app.close();
  });

  it('runs a review: map-reduce + grounding drops the hallucinated finding, keeps the valid one', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);

    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Sec', provider: 'openai', model: 'gpt-4.1', system_prompt: 'sec' },
      })
    ).json();

    const res = await app.inject({
      method: 'POST',
      url: `/pulls/${pr.id}/review`,
      payload: { agentId: agent.id },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.runs).toHaveLength(1);

    // runReview is fire-and-forget: wait for the background run, then read the
    // persisted reviews (the POST returns runIds, not the reviews themselves).
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const reviews = (
      await app.inject({ method: 'GET', url: `/pulls/${pr.id}/reviews` })
    ).json();
    expect(reviews).toHaveLength(1);

    const review = reviews[0];
    expect(review.verdict).toBe('request_changes');
    // Score is derived from the GROUNDED findings, not the model's self-reported
    // 42: grounding keeps one CRITICAL (line 11) ⇒ 100 − 35 = 65.
    expect(review.score).toBe(65);
    // grounding kept only the valid finding (line 11), dropped the line-999 one
    expect(review.findings).toHaveLength(1);
    expect(review.findings[0].file).toBe('src/config.ts');
    expect(review.findings[0].start_line).toBe(11);

    // a run_traces document was written (single doc)
    const runId = body.runs[0].run_id;
    await waitForRunTrace(pg.handle.db, runId);
    const trace = (await app.inject({ method: 'GET', url: `/runs/${runId}/trace` })).json();
    expect(trace.config.model).toBe('gpt-4.1');
    expect(trace.stats.grounding).toBe('1/2 passed');
    expect(trace.log.length).toBeGreaterThan(0);

    // agent_runs row populated for A5 to aggregate
    const [run] = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.id, runId));
    expect(run!.status).toBe('done');
    expect(run!.findingsCount).toBe(1);
    expect(run!.grounding).toBe('1/2 passed');

    await app.close();
  });

  it('SPEC-06: a run saves the skills it used; a run without the record reads as null', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Skilled', provider: 'openai', model: 'gpt-4.1', system_prompt: 's' },
      })
    ).json();
    const [skill] = await pg.handle.db
      .insert(t.skills)
      .values({
        workspaceId,
        name: 'no-secrets',
        description: '',
        type: 'custom',
        source: 'manual',
        body: 'Flag hardcoded keys.',
      })
      .returning();
    const linked = await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skill_ids: [skill!.id] },
    });
    expect(linked.statusCode).toBe(200);

    const res = await app.inject({
      method: 'POST',
      url: `/pulls/${pr.id}/review`,
      payload: { agentId: agent.id },
    });
    const runId = res.json().runs[0].run_id;
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });

    const runRow = async (id: string) =>
      (await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.id, id)))[0]!;
    const run = await runRow(runId);
    expect(run.status).toBe('done');
    expect(run.skills).toEqual([{ id: skill!.id, name: 'no-secrets' }]);

    const [old] = await pg.handle.db
      .insert(t.agentRuns)
      .values({ workspaceId, prId: pr.id, status: 'done' })
      .returning();
    expect((await runRow(old!.id)).skills).toBeNull();

    await app.close();
  });

  it('M1 cost: a run persists its cost; the PR list sums known run costs per PR', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { repo, pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const { pr: unreviewed } = await (async () => {
      const [p] = await pg.handle.db
        .insert(t.pullRequests)
        .values({
          workspaceId,
          repoId: repo.id,
          number: 483,
          title: 'Never reviewed',
          author: 'deepak.r',
          branch: 'feat/x',
          base: 'main',
          headSha: 'ffff',
          additions: 1,
          deletions: 0,
          filesCount: 1,
          status: 'needs_review',
        })
        .returning();
      return { pr: p! };
    })();

    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Cost', provider: 'openai', model: 'gpt-4.1', system_prompt: 'c' },
      })
    ).json();
    const res = await app.inject({
      method: 'POST',
      url: `/pulls/${pr.id}/review`,
      payload: { agentId: agent.id },
    });
    const runId = res.json().runs[0].run_id;
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });

    // The mock LLM reports $0.001 per call → the run's cost is known and positive,
    // and the same value lands in agent_runs, the run summary and the trace.
    const [run] = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.id, runId));
    expect(run!.costUsd).toBeGreaterThan(0);
    const runs = (await app.inject({ method: 'GET', url: `/pulls/${pr.id}/runs` })).json();
    expect(runs.find((r: { run_id: string }) => r.run_id === runId)?.cost_usd).toBeCloseTo(run!.costUsd!);
    await waitForRunTrace(pg.handle.db, runId);
    const trace = (await app.inject({ method: 'GET', url: `/runs/${runId}/trace` })).json();
    expect(trace.stats.cost_usd).toBeCloseTo(run!.costUsd!);

    // A failed run (cost unknown) does not break the sum; a second priced run adds up.
    await pg.handle.db.insert(t.agentRuns).values([
      { workspaceId, prId: pr.id, status: 'failed', costUsd: null },
      { workspaceId, prId: pr.id, status: 'done', costUsd: 0.002 },
    ]);

    const list = (await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` })).json();
    const row = list.find((p: { id: string }) => p.id === pr.id);
    expect(row.cost_usd).toBeCloseTo(run!.costUsd! + 0.002);
    // The mock provider omits costEstimated → billed → the total is exact, not "~".
    expect(run!.costEstimated).toBe(false);
    expect(row.cost_estimated).toBe(false);
    const empty = list.find((p: { id: string }) => p.id === unreviewed.id);
    expect(empty.cost_usd).toBeNull();

    await app.close();
  });

  it('M1 addendum: backfill estimates old runs from tokens × live price; PR total turns approximate', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { repo, pr } = await setupRepoAndPr(pg.handle.db, workspaceId);

    const [oldRun, unpriced, failed, billed] = await pg.handle.db
      .insert(t.agentRuns)
      .values([
        // pre-M1 successful run: tokens, no cost → gets estimated
        { workspaceId, prId: pr.id, status: 'done', model: 'deepseek/deepseek-v4-flash', tokensIn: 2867, tokensOut: 277 },
        // model without a live price → stays unknown
        { workspaceId, prId: pr.id, status: 'done', model: 'mystery/model', tokensIn: 100, tokensOut: 10 },
        // failed run → never backfilled
        { workspaceId, prId: pr.id, status: 'failed', model: 'deepseek/deepseek-v4-flash', tokensIn: 0, tokensOut: 0 },
        // already-billed run → untouched
        { workspaceId, prId: pr.id, status: 'done', model: 'deepseek/deepseek-v4-flash', tokensIn: 50, tokensOut: 5, costUsd: 0.00005 },
      ])
      .returning();
    await pg.handle.db.insert(t.runTraces).values({
      runId: oldRun!.id,
      trace: {
        config: { agent: 'Sec', version: '1', provider: 'openrouter', model: 'deepseek/deepseek-v4-flash', pr: 482, source: 'local' },
        stats: { duration_ms: 1, tokens_in: 2867, tokens_out: 277, findings: 0, grounding: '0/0 passed' },
        prompt_assembly: { system: 's', user: 'u' },
        tool_calls: [],
        raw_output: '',
        memory_pulled: [],
        specs_read: [],
        log: [],
      },
    });

    const prices: Record<string, { in: number; out: number }> = {
      'deepseek/deepseek-v4-flash': { in: 0.09, out: 0.18 },
    };
    const report = await backfillEstimatedCosts(pg.handle.db, (m) => prices[m] ?? null);
    const expected = (2867 * 0.09 + 277 * 0.18) / 1_000_000;
    expect(report.updated).toBe(1);
    expect(report.totalUsd).toBeCloseTo(expected, 12);
    expect(report.skippedModels).toEqual({ 'mystery/model': 1 });

    const byId = async (id: string) =>
      (await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.id, id)))[0]!;
    expect((await byId(oldRun!.id)).costUsd).toBeCloseTo(expected, 12);
    expect((await byId(oldRun!.id)).costEstimated).toBe(true);
    expect((await byId(unpriced!.id)).costUsd).toBeNull();
    expect((await byId(failed!.id)).costUsd).toBeNull();
    expect((await byId(billed!.id)).costUsd).toBe(0.00005);
    expect((await byId(billed!.id)).costEstimated).toBe(false);

    // trace document agrees with the run row
    const trace = (await app.inject({ method: 'GET', url: `/runs/${oldRun!.id}/trace` })).json();
    expect(trace.stats.cost_usd).toBeCloseTo(expected, 12);
    expect(trace.stats.cost_estimated).toBe(true);

    // idempotent: a second pass changes nothing
    const again = await backfillEstimatedCosts(pg.handle.db, (m) => prices[m] ?? null);
    expect(again.updated).toBe(0);

    // PR total = billed + estimated, and is flagged approximate
    const list = (await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` })).json();
    const row = list.find((p: { id: string }) => p.id === pr.id);
    expect(row.cost_usd).toBeCloseTo(expected + 0.00005, 12);
    expect(row.cost_estimated).toBe(true);

    await app.close();
  });

  it('HW1: PR list findings_summary + score = latest review per agent, dismissed excluded', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { repo, pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const SEC = '00000000-0000-4000-8000-0000000000a1';
    const PERF = '00000000-0000-4000-8000-0000000000a2';

    const addReview = async (agentId: string, createdAt: string, findings: { severity: string; dismissed?: boolean }[]) => {
      const [rv] = await pg.handle.db
        .insert(t.reviews)
        .values({ workspaceId, prId: pr.id, agentId, kind: 'review', createdAt: new Date(createdAt) })
        .returning();
      if (findings.length > 0) {
        await pg.handle.db.insert(t.findings).values(
          findings.map((f, i) => ({
            reviewId: rv!.id,
            file: 'src/config.ts',
            startLine: i + 1,
            endLine: i + 1,
            severity: f.severity,
            category: 'security',
            title: `${f.severity} ${i}`,
            rationale: 'r',
            confidence: 0.9,
            dismissedAt: f.dismissed ? new Date() : null,
          })),
        );
      }
    };
    // Security: an OLD run with 3 CRITICAL (must be ignored) and a NEW run with
    // 1 CRITICAL + 1 WARNING + 1 dismissed WARNING. Performance: one run, 1 SUGGESTION.
    await addReview(SEC, '2026-11-20T10:00:00Z', [{ severity: 'CRITICAL' }, { severity: 'CRITICAL' }, { severity: 'CRITICAL' }]);
    await addReview(SEC, '2026-11-21T10:00:00Z', [
      { severity: 'CRITICAL' },
      { severity: 'WARNING' },
      { severity: 'WARNING', dismissed: true },
    ]);
    await addReview(PERF, '2026-11-21T09:00:00Z', [{ severity: 'SUGGESTION' }]);

    const list = (await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` })).json();
    const row = list.find((p: { id: string }) => p.id === pr.id);
    expect(row.findings_summary).toEqual({ CRITICAL: 1, WARNING: 1, SUGGESTION: 1 });
    // scoreFromFindings: 100 − 35 − 12 − 3 = 50 (same set as findings_summary).
    expect(row.score).toBe(50);

    await app.close();
  });

  it('HW1: aggregation edge cases — null agent, summary reviews, zero open findings, other workspace', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { repo, pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const [otherWs] = await pg.handle.db.insert(t.workspaces).values({ name: 'other' }).returning();

    const add = async (
      values: { agentId: string | null; kind: 'review' | 'summary'; ws?: string; createdAt: string },
      findings: { severity: string; dismissed?: boolean }[],
    ) => {
      const [rv] = await pg.handle.db
        .insert(t.reviews)
        .values({
          workspaceId: values.ws ?? workspaceId,
          prId: pr.id,
          agentId: values.agentId,
          kind: values.kind,
          createdAt: new Date(values.createdAt),
        })
        .returning();
      for (const [i, f] of findings.entries()) {
        await pg.handle.db.insert(t.findings).values({
          reviewId: rv!.id,
          file: 'a.ts',
          startLine: i + 1,
          endLine: i + 1,
          severity: f.severity,
          category: 'bug',
          title: `t${i}`,
          rationale: 'r',
          confidence: 0.9,
          dismissedAt: f.dismissed ? new Date() : null,
        });
      }
    };
    // Two agent-less reviews: each counts on its own (both findings kept).
    await add({ agentId: null, kind: 'review', createdAt: '2026-11-21T10:00:00Z' }, [{ severity: 'WARNING' }]);
    await add({ agentId: null, kind: 'review', createdAt: '2026-11-21T11:00:00Z' }, [{ severity: 'SUGGESTION' }]);
    // A summary review must be ignored.
    await add({ agentId: null, kind: 'summary', createdAt: '2026-11-22T10:00:00Z' }, [{ severity: 'CRITICAL' }]);
    // Another workspace's review on the same PR id must not leak in.
    await add({ agentId: null, kind: 'review', ws: otherWs!.id, createdAt: '2026-11-22T11:00:00Z' }, [{ severity: 'CRITICAL' }]);

    let list = (await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` })).json();
    let row = list.find((p: { id: string }) => p.id === pr.id);
    expect(row.findings_summary).toEqual({ CRITICAL: 0, WARNING: 1, SUGGESTION: 1 });
    expect(row.score).toBe(100 - 12 - 3);

    // Reviewed PR whose only findings are dismissed → all-zero summary, score 100.
    const { repo: repo2, pr: pr2 } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const [rv2] = await pg.handle.db
      .insert(t.reviews)
      .values({ workspaceId, prId: pr2.id, agentId: null, kind: 'review' })
      .returning();
    await pg.handle.db.insert(t.findings).values({
      reviewId: rv2!.id, file: 'a.ts', startLine: 1, endLine: 1, severity: 'CRITICAL',
      category: 'bug', title: 't', rationale: 'r', confidence: 0.9, dismissedAt: new Date(),
    });
    list = (await app.inject({ method: 'GET', url: `/repos/${repo2.id}/pulls` })).json();
    row = list.find((p: { id: string }) => p.id === pr2.id);
    expect(row.findings_summary).toEqual({ CRITICAL: 0, WARNING: 0, SUGGESTION: 0 });
    expect(row.score).toBe(100);

    await app.close();
  });

  it('HW1: a never-reviewed PR has no findings_summary and no score', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { repo, pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const list = (await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` })).json();
    const row = list.find((p: { id: string }) => p.id === pr.id);
    expect(row.findings_summary).toBeNull();
    expect(row.score).toBeNull();
    await app.close();
  });

  it('dual-provider structured output: anthropic provider returns the same Review shape', async () => {
    const app = await appWith(REVIEW_FIXTURE, 'anthropic');
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Claude Rev', provider: 'anthropic', model: 'claude-x', system_prompt: 'rev' },
      })
    ).json();
    await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } });
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const reviews = (
      await app.inject({ method: 'GET', url: `/pulls/${pr.id}/reviews` })
    ).json();
    expect(reviews[0].findings).toHaveLength(1);
    expect(reviews[0].model).toBe('claude-x');
    await app.close();
  });

  it('finding actions: accept, dismiss', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'ActAgent', provider: 'openai', model: 'gpt-4.1', system_prompt: 's' },
      })
    ).json();
    await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } });
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const reviews = (
      await app.inject({ method: 'GET', url: `/pulls/${pr.id}/reviews` })
    ).json();
    const findingId = reviews[0].findings[0].id;

    const accepted = (
      await app.inject({ method: 'POST', url: `/findings/${findingId}/accept` })
    ).json();
    expect(accepted.finding.accepted_at).not.toBeNull();

    const dismissed = (
      await app.inject({ method: 'POST', url: `/findings/${findingId}/dismiss` })
    ).json();
    expect(dismissed.finding.dismissed_at).not.toBeNull();
    expect(dismissed.finding.accepted_at).toBeNull();

    await app.close();
  });

  it('SSE: /runs/:id/events streams events and completes', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'SseAgent', provider: 'openai', model: 'gpt-4.1', system_prompt: 's' },
      })
    ).json();
    // The run is synchronous; events are buffered on the bus. Subscribing after
    // the run still replays the buffer (replay-first semantics), then completes.
    const body = (
      await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } })
    ).json();
    const runId = body.runs[0].run_id;

    const sse = await app.inject({ method: 'GET', url: `/runs/${runId}/events` });
    expect(sse.statusCode).toBe(200);
    expect(sse.headers['content-type']).toContain('text/event-stream');
    // The replay buffer should contain our log lines as SSE `data:` frames.
    expect(sse.payload).toContain('Starting review');
    expect(sse.payload).toContain('Citation grounding');
    await app.close();
  });

  it('run all enabled agents reviews with each enabled agent', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const body = (
      await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { all: true } })
    ).json();
    // seed has 2 enabled agents; we may have created more above in this PR's ws.
    expect(body.runs.length).toBeGreaterThanOrEqual(2);
    await app.close();
  });
});
