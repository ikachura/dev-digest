import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { count, eq, inArray } from 'drizzle-orm';
import type { Review } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import {
  MockEmbedder,
  MockGitClient,
  MockGitHubClient,
  MockLLMProvider,
  MockSecretsProvider,
} from '../src/adapters/mocks.js';
import { ReviewRepository } from '../src/modules/reviews/repository.js';
import type { AgentRow } from '../src/db/rows.js';
import * as t from '../src/db/schema.js';

/**
 * SPEC-08 — launch of a multi-agent run over HTTP, and the end of agent runs in the
 * database: one transaction, also when two ends meet at the same moment.
 */

const d = (await dockerAvailable()) ? describe : describe.skip;

const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  stripeKey: "sk_live_xxx",
   redisUrl: x,`;

const FINDING: Review['findings'][number] = {
  id: 'f-1',
  severity: 'CRITICAL',
  category: 'security',
  title: 'Hardcoded key',
  file: 'src/config.ts',
  start_line: 11,
  end_line: 11,
  rationale: 'A live key is committed.',
  confidence: 0.9,
};
const REVIEW: Review = {
  verdict: 'request_changes',
  summary: 'A key.',
  score: 65,
  findings: [FINDING],
};

const REPEAT = Array.from({ length: 20 }, (_, i) => i);

d('SPEC-08 multi-agent launch (Testcontainers pg)', () => {
  let pg: PgFixture;
  let db: PgFixture['handle']['db'];
  let repo: ReviewRepository;
  let workspaceId: string;
  let agents: AgentRow[];
  let foreignAgentId: string;
  let prSeq = 0;

  const newAgent = (ws: string, name: string) => ({
    workspaceId: ws,
    name,
    provider: 'openai' as const,
    model: 'gpt-4.1',
    systemPrompt: 'You are a reviewer.',
    enabled: false, // so that `all: true` runs only the seeded agents
    repoIntel: false,
  });

  beforeAll(async () => {
    pg = await startPg();
    db = pg.handle.db;
    repo = new ReviewRepository(db);
    await seed(db);
    workspaceId = (await db.select().from(t.workspaces))[0]!.id;
    agents = await db
      .insert(t.agents)
      .values(Array.from({ length: 11 }, (_, i) => newAgent(workspaceId, `Multi ${i}`)))
      .returning();
    const [other] = await db.insert(t.workspaces).values({ name: 'other' }).returning();
    const [foreign] = await db.insert(t.agents).values(newAgent(other!.id, 'Foreign')).returning();
    foreignAgentId = foreign!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  async function newPr() {
    const name = `multi-${prSeq++}`;
    const [repoRow] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repoRow!.id,
        number: 1,
        title: 'Add a key',
        author: 'dev',
        branch: 'feat/key',
        base: 'main',
        headSha: 'head-sha',
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'needs_review',
      })
      .returning();
    return pr!;
  }

  function appWith(env: Record<string, string> = { NODE_ENV: 'test' }) {
    return buildApp({
      config: loadConfig({ ...process.env, ...env } as NodeJS.ProcessEnv),
      db,
      overrides: {
        secrets: new MockSecretsProvider(),
        github: new MockGitHubClient(),
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        llm: { openai: new MockLLMProvider('openai', { structured: REVIEW }) },
      },
    });
  }

  const parentOf = async (id: string) =>
    (await db.select().from(t.multiAgentRuns).where(eq(t.multiAgentRuns.id, id)))[0]!;
  const runOf = async (id: string) =>
    (await db.select().from(t.agentRuns).where(eq(t.agentRuns.id, id)))[0];
  const reviewsOf = (runId: string) =>
    db.select().from(t.reviews).where(eq(t.reviews.runId, runId));
  const runCounts = async () => [
    (await db.select({ n: count() }).from(t.multiAgentRuns))[0]!.n,
    (await db.select({ n: count() }).from(t.agentRuns))[0]!.n,
  ];

  // ---- launch over HTTP -----------------------------------------------------

  describe('POST /pulls/:id/review', () => {
    async function post(payload: unknown, prId?: string) {
      const app = await appWith();
      const pr = prId ?? (await newPr()).id;
      const res = await app.inject({ method: 'POST', url: `/pulls/${pr}/review`, payload: payload as object });
      const runs = res.statusCode === 200 ? await waitForPrRuns(db, pr) : [];
      await app.close();
      return { res, body: res.json(), runs, prId: pr };
    }

    it('agentIds creates one parent and one run per different agent (AC-8)', async () => {
      const [a, b] = agents;
      const { res, body, runs, prId } = await post({ agentIds: [a!.id, b!.id, a!.id] });
      expect(res.statusCode).toBe(200);
      expect(body.runs.map((r: { agent_id: string }) => r.agent_id)).toEqual([a!.id, b!.id]);
      const parent = await parentOf(body.multi_agent_run_id);
      expect(parent).toMatchObject({ workspaceId, prId, commitSha: 'head-sha' });
      expect(parent.finishedAt!.getTime()).toBeGreaterThan(parent.ranAt.getTime());
      expect(runs).toHaveLength(2);
      for (const run of runs) {
        expect(run).toMatchObject({ status: 'done', multiAgentRunId: parent.id, findingsCount: 1 });
        expect(await reviewsOf(run.id)).toHaveLength(1);
      }
      // Each response run id is the row of its own agent.
      for (const r of body.runs) expect((await runOf(r.run_id))!.agentId).toBe(r.agent_id);
      const [pr] = await db.select().from(t.pullRequests).where(eq(t.pullRequests.id, prId));
      expect(pr!.lastReviewedSha).toBe('head-sha');
    });

    it('one agent in agentIds has a parent too (AC-8)', async () => {
      const { body, runs } = await post({ agentIds: [agents[0]!.id] });
      expect(runs.map((r) => r.multiAgentRunId)).toEqual([body.multi_agent_run_id]);
      expect((await parentOf(body.multi_agent_run_id)).finishedAt).not.toBeNull();
    });

    it('one id in upper and lower case is one agent; 10 ids plus such a repeat pass (AC-8)', async () => {
      const id = agents[0]!.id;
      expect((await post({ agentIds: [id.toUpperCase(), id] })).body.runs).toHaveLength(1);
      const ten = agents.slice(0, 10).map((a) => a.id);
      const { res, runs } = await post({ agentIds: [...ten, id.toUpperCase()] });
      expect(res.statusCode).toBe(200);
      expect(runs).toHaveLength(10);
    });

    it('agentId and all: true keep their answer and have no parent (AC-10)', async () => {
      const [parentsBefore] = await runCounts();
      for (const payload of [{ agentId: agents[0]!.id }, { all: true }]) {
        const { res, body, runs } = await post(payload);
        expect(res.statusCode).toBe(200);
        expect(Object.keys(body)).toEqual(['pr_id', 'runs', 'reviews']);
        expect(body.runs.length).toBeGreaterThan(0);
        expect(Object.keys(body.runs[0])).toEqual(['run_id', 'agent_id', 'agent_name']);
        expect(runs.every((r) => r.multiAgentRunId === null)).toBe(true);
      }
      expect((await runCounts())[0]).toBe(parentsBefore);
    });

    it('rejects a wrong request with the exact error and creates no run (AC-9)', async () => {
      const prId = (await newPr()).id;
      const id = agents[0]!.id;
      const before = await runCounts();
      const cases: [unknown, number, string][] = [
        [{ agentIds: [] }, 400, 'invalid_run_request'],
        [{ agentIds: agents.map((a) => a.id) }, 400, 'invalid_run_request'],
        [{ agentIds: [id], agentId: id }, 400, 'invalid_run_request'],
        [{ agentIds: [id], all: true }, 400, 'invalid_run_request'],
        [{ agentIds: [id], all: false }, 400, 'invalid_run_request'],
        [{ agentIds: [id, randomUUID()] }, 404, 'not_found'],
        [{ agentIds: [id, foreignAgentId] }, 404, 'not_found'],
        [{ agentIds: [id, 'not-a-uuid'] }, 422, 'validation_error'],
      ];
      for (const [payload, status, code] of cases) {
        const { res, body } = await post(payload, prId);
        expect([payload, res.statusCode, body.error?.code]).toEqual([payload, status, code]);
      }
      expect(await runCounts()).toEqual(before);
    });

    it('keeps the limit of 10 launch requests per minute (Security)', async () => {
      const app = await appWith({ NODE_ENV: 'production', LOG_LEVEL: 'silent' });
      const prId = (await newPr()).id;
      const before = await runCounts();
      const statuses: number[] = [];
      for (let i = 0; i < 11; i++) {
        const res = await app.inject({
          method: 'POST',
          url: `/pulls/${prId}/review`,
          payload: { agentIds: [] },
        });
        statuses.push(res.statusCode);
      }
      await app.close();
      expect(statuses).toEqual([...Array(10).fill(400), 429]);
      expect(await runCounts()).toEqual(before);
    });
  });

  // ---- the end of agent runs ------------------------------------------------

  describe('ending an agent run', () => {
    const VALUES = {
      status: 'done' as const,
      durationMs: 5,
      tokensIn: 1,
      tokensOut: 1,
      findingsCount: 1,
      grounding: '1/1 passed',
      score: 65,
    };

    async function launch(n: number) {
      const prId = (await newPr()).id;
      const { id, runIds } = await repo.createMultiAgentRun({
        workspaceId,
        prId,
        agents: agents.slice(0, n),
      });
      const complete = (runId: string) =>
        repo.completeAgentRun(runId, VALUES, {
          review: {
            workspaceId,
            prId,
            agentId: null,
            kind: 'review',
            verdict: 'comment',
            summary: 's',
            score: 65,
            model: 'm',
          },
          findings: [FINDING],
          headSha: 'head-sha',
        });
      return { id, runIds, complete, finishedAt: async () => (await parentOf(id)).finishedAt };
    }

    it('creates nothing when one of the runs cannot be created', async () => {
      const prId = (await newPr()).id;
      const before = await runCounts();
      const unknown = { ...agents[1]!, id: randomUUID() };
      await expect(
        repo.createMultiAgentRun({ workspaceId, prId, agents: [agents[0]!, unknown] }),
      ).rejects.toThrow();
      expect(await runCounts()).toEqual(before);
    });

    it('sets finished_at when the last run ends, not before (AC-31)', async () => {
      const run = await launch(3);
      await run.complete(run.runIds[0]!);
      await repo.completeAgentRun(run.runIds[1]!, { ...VALUES, status: 'failed', error: 'x' });
      expect(await run.finishedAt()).toBeNull();
      await repo.cancelRunIfRunning(workspaceId, run.runIds[2]!);
      expect(await run.finishedAt()).toBeInstanceOf(Date);
      expect(await runOf(run.runIds[2]!)).toMatchObject({
        status: 'cancelled',
        error: 'Cancelled by user',
        durationMs: expect.any(Number),
      });
    });

    it('sets finished_at when the last two runs end at the same time (AC-31)', async () => {
      for (const _ of REPEAT) {
        const run = await launch(2);
        const saved = await Promise.all(run.runIds.map(run.complete));
        expect(saved.every((s) => s?.findings.length === 1)).toBe(true);
        expect(await run.finishedAt()).not.toBeNull();
      }
      // Two results also wait for each other on the PR row; these two only on the parent.
      for (const _ of REPEAT) {
        const run = await launch(2);
        await Promise.all(run.runIds.map((id) => repo.cancelRunIfRunning(workspaceId, id)));
        expect(await run.finishedAt()).not.toBeNull();
      }
    });

    it('does not set finished_at for reaped runs, nor when an ended run is deleted (AC-31)', async () => {
      const run = await launch(2);
      await run.complete(run.runIds[0]!);
      await repo.reapStaleRunningRuns();
      expect((await runOf(run.runIds[1]!))!.status).toBe('failed');
      expect(await run.finishedAt()).toBeNull();
      expect(await repo.deleteAgentRun(workspaceId, run.runIds[0]!)).toBe(true);
      expect(await reviewsOf(run.runIds[0]!)).toEqual([]);
      expect(await run.finishedAt()).toBeNull();
    });

    it('sets finished_at when the last running run is deleted (AC-31)', async () => {
      const run = await launch(2);
      await run.complete(run.runIds[0]!);
      await repo.deleteAgentRun(workspaceId, run.runIds[1]!);
      expect(await run.finishedAt()).not.toBeNull();
    });

    it('never changes a run that has ended', async () => {
      const run = await launch(1);
      const [runId] = run.runIds;
      await run.complete(runId!);
      const [row, end] = [await runOf(runId!), await run.finishedAt()];
      expect(await run.complete(runId!)).toBeNull();
      expect(await repo.completeAgentRun(runId!, { ...VALUES, status: 'failed' })).toBeNull();
      expect(await repo.cancelRunIfRunning(workspaceId, runId!)).toBe(false);
      expect(await runOf(runId!)).toEqual(row);
      expect(await reviewsOf(runId!)).toHaveLength(1);
      expect(await run.finishedAt()).toEqual(end);
    });

    it('saves nothing of a result that cannot be saved completely', async () => {
      const run = await launch(1);
      const [runId] = run.runIds;
      const prId = (await runOf(runId!))!.prId!;
      await expect(
        repo.completeAgentRun(runId!, VALUES, {
          review: {
            workspaceId,
            prId,
            agentId: null,
            kind: 'review',
            verdict: null,
            summary: null,
            score: null,
            model: null,
          },
          findings: [{ ...FINDING, title: 'NUL \u0000' }],
          headSha: 'head-sha',
        }),
      ).rejects.toThrow();
      expect((await runOf(runId!))!.status).toBe('running');
      expect(await reviewsOf(runId!)).toEqual([]);
      expect(await run.finishedAt()).toBeNull();
    });

    it('cancelling and completing at the same time never mix (AC-22)', async () => {
      for (const i of REPEAT) {
        const run = await launch(1);
        const runId = run.runIds[0]!;
        const winners: string[] = [];
        const cancel = async () => {
          if (await repo.cancelRunIfRunning(workspaceId, runId)) winners.push('cancelled');
        };
        const complete = async () => {
          if (await run.complete(runId)) winners.push('done');
        };
        // Alternate which one is sent first, so both outcomes are likely.
        await Promise.all(i % 2 ? [cancel(), complete()] : [complete(), cancel()]);
        const { status } = (await runOf(runId))!;
        expect(winners).toEqual([status]); // only one of the two ended the run
        const reviews = await reviewsOf(runId);
        const findings = reviews.length
          ? await db.select().from(t.findings).where(inArray(t.findings.reviewId, reviews.map((r) => r.id)))
          : [];
        expect([status, reviews.length, findings.length]).toEqual(
          status === 'done' ? ['done', 1, 1] : ['cancelled', 0, 0],
        );
        expect(await run.finishedAt()).not.toBeNull();
      }
    });

    it('deleting and completing at the same time leaves no review without its run', async () => {
      for (const i of REPEAT) {
        const run = await launch(1);
        const runId = run.runIds[0]!;
        const remove = () => repo.deleteAgentRun(workspaceId, runId);
        const complete = () => run.complete(runId);
        await Promise.all(i % 2 ? [remove(), complete()] : [complete(), remove()]);
        expect(await runOf(runId)).toBeUndefined();
        expect(await reviewsOf(runId)).toEqual([]);
        expect(await run.finishedAt()).not.toBeNull();
      }
    });
  });
});
