import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { AgentRunEstimate, MultiAgentRun } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { MockGitHubClient, MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';
import { seed } from '../src/db/seed.js';
import { ReviewRepository } from '../src/modules/reviews/repository.js';
import * as t from '../src/db/schema.js';

/** SPEC-08: the read routes of multi-agent runs against a real Postgres. */

const d = (await dockerAvailable()) ? describe : describe.skip;

type RunInsert = Partial<typeof t.agentRuns.$inferInsert>;

d('multi-agent results (Testcontainers pg)', () => {
  let pg: PgFixture;
  let db: PgFixture['handle']['db'];
  let app: FastifyInstance;
  let ws: string;
  let otherWs: string;
  let seq = 0;

  const llm = new MockLLMProvider('openai');
  const githubCalls: string[] = [];
  const github = new Proxy(new MockGitHubClient(), {
    get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver) as unknown;
      if (typeof value === 'function') githubCalls.push(String(key));
      return value;
    },
  });

  beforeAll(async () => {
    pg = await startPg();
    db = pg.handle.db;
    await seed(db);
    ws = (await db.select().from(t.workspaces))[0]!.id;
    otherWs = (await db.insert(t.workspaces).values({ name: 'other' }).returning())[0]!.id;
    app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv),
      db,
      overrides: {
        secrets: new MockSecretsProvider(),
        github,
        llm: { openai: llm, anthropic: llm, openrouter: llm },
      },
    });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  async function addAgent(name: string, workspaceId = ws): Promise<string> {
    const [row] = await db
      .insert(t.agents)
      .values({ workspaceId, name, provider: 'openai', model: 'm', systemPrompt: 'p' })
      .returning();
    return row!.id;
  }
  async function addPr(workspaceId = ws, repoId?: string) {
    const name = `multi-${seq++}`;
    const repo =
      repoId ??
      (
        await db
          .insert(t.repos)
          .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
          .returning()
      )[0]!.id;
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo,
        number: seq,
        title: `PR ${name}`,
        author: 'dev',
        branch: 'b',
        base: 'main',
        headSha: 'head',
      })
      .returning();
    return pr!;
  }
  async function addParent(prId: string, over: Partial<typeof t.multiAgentRuns.$inferInsert> = {}) {
    const [row] = await db
      .insert(t.multiAgentRuns)
      .values({ workspaceId: ws, prId, ranAt: new Date('2026-12-26T10:00:00Z'), ...over })
      .returning();
    return row!;
  }
  async function addRun(over: RunInsert): Promise<string> {
    const [row] = await db
      .insert(t.agentRuns)
      .values({ workspaceId: ws, status: 'done', durationMs: 1000, costUsd: 0.25, ...over })
      .returning();
    return row!.id;
  }
  async function addReview(prId: string, runId: string, lines: number[] = [], workspaceId = ws) {
    const [review] = await db
      .insert(t.reviews)
      .values({ workspaceId, prId, runId, kind: 'review', summary: 'S', score: 70 })
      .returning();
    if (lines.length) {
      await db.insert(t.findings).values(
        lines.map((line) => ({
          reviewId: review!.id,
          file: 'src/a.ts',
          startLine: line,
          endLine: line,
          severity: 'WARNING',
          category: 'bug',
          title: `Line ${line}`,
          rationale: 'r',
          confidence: 0.9,
        })),
      );
    }
    return review!.id;
  }
  /** A launch with one finished agent. */
  async function addDone(prId: string, over: Partial<typeof t.multiAgentRuns.$inferInsert> = {}) {
    const parent = await addParent(prId, over);
    const runId = await addRun({ prId, multiAgentRunId: parent.id });
    const reviewId = await addReview(prId, runId);
    return { id: parent.id, runId, reviewId };
  }

  const get = (url: string) => app.inject({ method: 'GET', url });
  async function read(id: string): Promise<MultiAgentRun> {
    const res = await get(`/multi-agent-runs/${id}`);
    expect(res.statusCode).toBe(200);
    // Strict: the answer has every field of the contract and no other.
    return MultiAgentRun.strict().parse(res.json());
  }
  async function expect404(id: string) {
    const res = await get(`/multi-agent-runs/${id}`);
    expect([res.statusCode, res.json().error.code]).toEqual([404, 'not_found']);
  }
  async function latest(of: 'repos' | 'pulls', id: string): Promise<string | null> {
    const res = await get(`/${of}/${id}/multi-agent-runs/latest`);
    expect(res.statusCode).toBe(200);
    expect(Object.keys(res.json())).toEqual(['id']);
    return res.json().id;
  }

  describe('GET /multi-agent-runs/:id', () => {
    it('gives running, done, failed, cancelled and deleted-agent runs in one answer (AC-20, AC-22)', async () => {
      const pr = await addPr();
      const parent = await addParent(pr.id);
      const base = { prId: pr.id, multiAgentRunId: parent.id };
      const noResult = { ...base, costUsd: null, durationMs: null };
      const add = async (name: string, over: RunInsert) => addRun({ agentId: await addAgent(name), ...over });

      const running = await add('Agent E', { ...noResult, status: 'running' });
      const done = await add('Agent A', { ...base, costEstimated: true });
      await addReview(pr.id, done, [20, 5]);
      // A result that should not be there is not shown.
      const failed = await add('Agent B', { ...noResult, status: 'failed', error: 'No key' });
      await addReview(pr.id, failed, [5]);
      const reaped = await add('Agent C', { ...noResult, status: 'failed' });
      const cancelled = await add('Agent D', { ...noResult, status: 'cancelled', error: 'Cancelled by user' });
      const goneAgent = await addAgent('Aaa');
      const ofDeleted = await addRun({ ...base, agentId: goneAgent });
      await addReview(pr.id, ofDeleted, [5]);
      await db.delete(t.agents).where(eq(t.agents.id, goneAgent));
      // Runs that belong to no launch, or to another one, are not in the answer.
      await addReview(pr.id, await addRun({ prId: pr.id }), [5]);
      await addDone(pr.id);

      const result = await read(parent.id);
      expect(result).toMatchObject({
        id: parent.id,
        repo_id: pr.repoId,
        pr_id: pr.id,
        pr_number: pr.number,
        pr_title: pr.title,
        ran_at: '2026-12-26T10:00:00.000Z',
        groups: [],
        total_duration_ms: null,
        total_cost_usd: 0.5,
        total_cost_estimated: true,
        runs_without_cost: 3,
      });
      const empty = { score: null, summary: null, findings: [], cost_usd: null, duration_ms: null };
      expect(result.columns).toMatchObject([
        {
          run_id: done,
          agent_name: 'Agent A',
          status: 'done',
          score: 70,
          summary: 'S',
          duration_ms: 1000,
          cost_usd: 0.25,
          cost_estimated: true,
          findings: [{ start_line: 5 }, { start_line: 20 }],
        },
        { run_id: failed, status: 'failed', error: 'No key', ...empty },
        { run_id: reaped, status: 'failed', error: null, ...empty },
        { run_id: cancelled, status: 'cancelled', ...empty },
        { run_id: running, status: 'running', ...empty },
        { run_id: ofDeleted, agent_id: null, agent_name: null, status: 'done', findings: [{ start_line: 5 }] },
      ]);

      // After a restart the runs have ended, although the end was not saved.
      await new ReviewRepository(db).reapStaleRunningRuns();
      const after = await read(parent.id);
      expect(after.total_duration_ms).toBeNull();
      expect(after.columns.map((c) => c.status)).toEqual(['done', 'failed', 'failed', 'cancelled', 'failed', 'done']);
      expect(after.groups).toMatchObject([
        { start_line: 5, is_conflict: false, takes: [{ run_id: done }, { run_id: ofDeleted }] },
        { start_line: 20, is_conflict: true, takes: [{ run_id: done }, { run_id: ofDeleted, severity: null }] },
      ]);
    });

    it('gives the total time in whole milliseconds (AC-31)', async () => {
      const pr = await addPr();
      const { id } = await addDone(pr.id);
      await pg.handle.sql`update multi_agent_runs
        set finished_at = ran_at + interval '1234.567 milliseconds' where id = ${id}`;
      expect((await read(id)).total_duration_ms).toBe(1234);
    });

    it('answers 404 for an unknown id, another workspace and a run without agent runs (AC-37)', async () => {
      const foreignPr = await addPr(otherWs);
      const foreign = await addParent(foreignPr.id, { workspaceId: otherWs });
      const runId = await addRun({ workspaceId: otherWs, prId: foreignPr.id, multiAgentRunId: foreign.id });
      await addReview(foreignPr.id, runId, [1], otherWs);
      await expect404(foreign.id);
      expect(await latest('repos', foreignPr.repoId)).toBeNull();
      expect(await latest('pulls', foreignPr.id)).toBeNull();
      // Also when only the parent is in the other workspace.
      const pr = await addPr();
      await expect404((await addDone(pr.id, { workspaceId: otherWs })).id);
      expect(await latest('pulls', pr.id)).toBeNull();
      await expect404(randomUUID());
      await expect404((await addParent((await addPr()).id)).id);
      expect((await get('/multi-agent-runs/latest')).statusCode).toBe(422);
    });

    it('shows no agent, review or run of another workspace', async () => {
      const pr = await addPr();
      const { id, runId } = await addDone(pr.id);
      const foreignAgent = await addAgent('Foreign', otherWs);
      await db.update(t.agentRuns).set({ agentId: foreignAgent }).where(eq(t.agentRuns.id, runId));
      await addRun({ workspaceId: otherWs, prId: pr.id, multiAgentRunId: id, status: 'failed' });
      const other = await addRun({ prId: pr.id, multiAgentRunId: id });
      await addReview(pr.id, other, [1], otherWs);
      expect((await read(id)).columns).toMatchObject([{ run_id: runId, agent_id: null, agent_name: null }]);
    });

    it('compares the saved commit with the head of the PR (AC-33)', async () => {
      const pr = await addPr();
      const { id } = await addDone(pr.id, { commitSha: 'head' });
      const unknown = await addDone(pr.id);
      expect(await read(id)).toMatchObject({ commit_sha: 'head', pr_changed: false });
      await db.update(t.pullRequests).set({ headSha: 'next' }).where(eq(t.pullRequests.id, pr.id));
      expect(await read(id)).toMatchObject({ commit_sha: 'head', pr_changed: true });
      expect(await read(unknown.id)).toMatchObject({ commit_sha: null, pr_changed: false });
    });
  });

  describe('GET …/multi-agent-runs/latest', () => {
    it('is null without a run, and the newest of the repository or of the PR (AC-15, AC-17)', async () => {
      const first = await addPr();
      const second = await addPr(ws, first.repoId);
      expect([await latest('repos', first.repoId), await latest('pulls', first.id)]).toEqual([null, null]);
      const a = await addDone(first.id, { ranAt: new Date('2026-12-26T10:00:00Z') });
      const b = await addDone(second.id, { ranAt: new Date('2026-12-26T11:00:00Z') });
      expect(await latest('repos', first.repoId)).toBe(b.id);
      expect(await latest('pulls', first.id)).toBe(a.id);
      expect(await latest('pulls', second.id)).toBe(b.id);
    });

    it('goes back to the older run when nothing of the newer one is left (AC-37)', async () => {
      const pr = await addPr();
      const older = await addDone(pr.id);
      const newer = await addDone(pr.id, { ranAt: new Date('2026-12-26T11:00:00Z') });
      const both = async () => [await latest('repos', pr.repoId), await latest('pulls', pr.id)];
      expect(await both()).toEqual([newer.id, newer.id]);

      // Only the review is deleted: the run stays `done` without a result (Q1).
      const kept = await addRun({ prId: pr.id, multiAgentRunId: newer.id, status: 'failed' });
      await new ReviewRepository(db).deleteReview(ws, newer.reviewId);
      expect((await read(newer.id)).columns.map((c) => c.run_id)).toEqual([kept]);
      expect(await both()).toEqual([newer.id, newer.id]);

      await new ReviewRepository(db).deleteAgentRun(ws, kept);
      await expect404(newer.id);
      expect(await both()).toEqual([older.id, older.id]);

      await new ReviewRepository(db).deleteAgentRun(ws, older.runId);
      expect(await both()).toEqual([null, null]);
    });

    it('is the launch that started later, also when the other one ends after it', async () => {
      const pr = await addPr();
      await addDone(pr.id, {
        ranAt: new Date('2026-12-26T10:00:00Z'),
        finishedAt: new Date('2026-12-26T10:09:00Z'),
      });
      const later = await addDone(pr.id, {
        ranAt: new Date('2026-12-26T10:01:00Z'),
        finishedAt: new Date('2026-12-26T10:02:00Z'),
      });
      expect(await latest('pulls', pr.id)).toBe(later.id);
      expect(await latest('repos', pr.repoId)).toBe(later.id);
    });

    it('is always the same run when two launches have equal times', async () => {
      const pr = await addPr();
      const ids = [(await addDone(pr.id)).id, (await addDone(pr.id)).id, (await addDone(pr.id)).id];
      const expected = ids.sort().at(-1);
      for (let i = 0; i < 3; i++) {
        expect(await latest('pulls', pr.id)).toBe(expected);
        expect(await latest('repos', pr.repoId)).toBe(expected);
      }
    });
  });

  describe('GET /agents/run-estimates', () => {
    it('averages the last 5 done local runs with their known costs (AC-6)', async () => {
      const [agent, idle, noCost] = [await addAgent('Est'), await addAgent('Idle'), await addAgent('No cost')];
      const run = (minute: number, over: RunInsert) =>
        addRun({ agentId: agent, ranAt: new Date(Date.UTC(2026, 11, 26, 12, minute)), ...over });
      // The oldest of six done runs, with values that would show in the averages.
      await run(0, { durationMs: 900_000, costUsd: 900, costEstimated: true });
      await run(1, { prId: (await addPr()).id, durationMs: 1000, costUsd: 0.5 });
      await run(2, { durationMs: 2000, costUsd: 0 });
      await run(3, { durationMs: 3000, costUsd: null, costEstimated: true });
      await run(4, { durationMs: 4000, costUsd: 0.25 });
      await run(5, { durationMs: null, costUsd: 0.25 });
      // Newer runs that do not count.
      await run(6, { durationMs: 900_000, costUsd: 900, source: 'ci' });
      await run(7, { durationMs: 900_000, costUsd: 900, status: 'failed' });
      await run(8, { durationMs: 900_000, costUsd: 900, status: 'cancelled' });
      await run(9, { durationMs: 900_000, costUsd: 900, status: 'running' });
      await run(10, { durationMs: 900_000, costUsd: 900, workspaceId: otherWs });
      await run(11, { agentId: idle, status: 'failed' });
      await run(12, { agentId: noCost, costUsd: null, costEstimated: true });

      const estimates = async () => {
        const res = await get('/agents/run-estimates');
        expect(res.statusCode).toBe(200);
        return AgentRunEstimate.strict().array().parse(res.json());
      };
      const of = async (id: string) => (await estimates()).filter((e) => e.agent_id === id);
      const expected = { agent_id: agent, avg_duration_ms: 2500, avg_cost_usd: 0.25, cost_estimated: false };
      expect(await of(agent)).toEqual([expected]);
      expect(await of(idle)).toEqual([]);
      expect(await of(noCost)).toEqual([
        { agent_id: noCost, avg_duration_ms: 1000, avg_cost_usd: null, cost_estimated: false },
      ]);

      await run(13, { durationMs: null, costUsd: 0.25, costEstimated: true }); // one estimate marks the average
      expect(await of(agent)).toEqual([
        { ...expected, avg_duration_ms: 3000, avg_cost_usd: 0.1875, cost_estimated: true },
      ]);
    });
  });

  it('calls no model and no GitHub (LLM cost)', () => {
    expect(llm.calls).toEqual([]);
    expect(githubCalls).toEqual([]);
  });
});
