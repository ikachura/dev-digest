import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import type { FastifyInstance } from 'fastify';
import { AgentPerf, AgentRunMetrics, AgentStats } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { MockGitHubClient, MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';
import { seed, DEFAULT_WORKSPACE_NAME } from '../src/db/seed.js';
import { ReviewRepository } from '../src/modules/reviews/repository.js';
import { schema } from '../src/db/schema.js';
import * as t from '../src/db/schema.js';

/** SPEC-06: both statistics routes against a real Postgres. */

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () =>
  loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv);

// 48 hours = twelve intervals of 4 hours.
const FROM = '2026-11-01T00:00:00.000Z';
const TO = '2026-11-03T00:00:00.000Z';
const RANGE = `from=${FROM}&to=${TO}`;
const MARK = 'SECRET-MARKER';

d('agent performance (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let ws: string;
  let otherWs: string;
  let ownPr: string;
  let otherPr: string;
  let agent: string;
  let idle: string;
  let otherAgent: string;
  const runIds: Record<string, string> = {};
  let firstFinding: string;

  const llm = new MockLLMProvider('openai');
  const githubCalls: string[] = [];
  const github = new Proxy(new MockGitHubClient(), {
    get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver) as unknown;
      if (typeof value === 'function') githubCalls.push(String(key));
      return value;
    },
  });
  const overrides = {
    secrets: new MockSecretsProvider(),
    github,
    llm: { openai: llm, anthropic: llm, openrouter: llm },
  };

  const db = () => pg.handle.db;
  const get = (url: string) => app.inject({ method: 'GET', url });
  async function perf(query = RANGE): Promise<AgentPerf> {
    const res = await get(`/agents/performance?${query}`);
    expect(res.statusCode).toBe(200);
    return res.json();
  }
  async function stats(id = agent, query = RANGE): Promise<AgentStats> {
    const res = await get(`/agents/${id}/stats?${query}`);
    expect(res.statusCode).toBe(200);
    return res.json();
  }

  async function addAgent(workspaceId: string, name: string, enabled = true): Promise<string> {
    const [row] = await db()
      .insert(t.agents)
      .values({ workspaceId, name, enabled, provider: 'openrouter', model: 'now', systemPrompt: MARK })
      .returning();
    return row!.id;
  }
  async function addPr(workspaceId: string, number: number): Promise<{ pr: string; repo: string }> {
    const [repo] = await db()
      .insert(t.repos)
      .values({ workspaceId, owner: 'perf', name: `r${number}`, fullName: `perf/r${number}` })
      .returning();
    const [pr] = await db()
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number,
        title: MARK,
        author: 'x',
        branch: 'b',
        base: 'main',
        headSha: 'cafe',
      })
      .returning();
    return { pr: pr!.id, repo: repo!.id };
  }
  async function addRun(at: string, over: Partial<typeof t.agentRuns.$inferInsert> = {}): Promise<string> {
    const [row] = await db()
      .insert(t.agentRuns)
      .values({
        workspaceId: ws,
        agentId: agent,
        prId: ownPr,
        ranAt: new Date(at),
        status: 'done',
        provider: 'openrouter',
        model: 'm1',
        durationMs: 1000,
        tokensIn: 100,
        tokensOut: 20,
        costUsd: 0.1,
        ...over,
      })
      .returning();
    return row!.id;
  }
  type Decision = 'accepted' | 'dismissed' | undefined;
  async function addReview(
    runId: string | null,
    items: [severity: string, category: string, decision?: Decision][],
    over: { workspaceId?: string; prId?: string } = {},
  ): Promise<string[]> {
    const [review] = await db()
      .insert(t.reviews)
      .values({ workspaceId: ws, prId: ownPr, agentId: agent, runId, kind: 'review', summary: MARK, ...over })
      .returning();
    const rows = await db()
      .insert(t.findings)
      .values(
        items.map(([severity, category, decision]) => ({
          reviewId: review!.id,
          file: 'a.ts',
          startLine: 1,
          endLine: 1,
          severity,
          category,
          title: MARK,
          rationale: MARK,
          suggestion: MARK,
          confidence: 1,
          acceptedAt: decision === 'accepted' ? new Date() : null,
          dismissedAt: decision === 'dismissed' ? new Date() : null,
        })),
      )
      .returning({ id: t.findings.id });
    return rows.map((r) => r.id);
  }

  beforeAll(async () => {
    pg = await startPg();
    await seed(db());
    // Before the rows: a boot marks every running run as failed.
    app = await buildApp({ config: config(), db: db(), overrides });

    const [own] = await db().select().from(t.workspaces).where(eq(t.workspaces.name, DEFAULT_WORKSPACE_NAME));
    ws = own!.id;
    const [other] = await db().insert(t.workspaces).values({ name: 'other-tenant' }).returning();
    otherWs = other!.id;
    ownPr = (await addPr(ws, 71)).pr;
    otherPr = (await addPr(otherWs, 72)).pr;
    agent = await addAgent(ws, 'Perf agent');
    idle = await addAgent(ws, 'Idle agent', false);
    otherAgent = await addAgent(otherWs, 'Foreign agent');
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  it('a workspace without finished runs → has_finished_runs false and no numbers', async () => {
    const res = await perf('');
    expect(res.has_finished_runs).toBe(false);
    expect(res.summary).toMatchObject({ runs: 0, total_cost_usd: null, accept_rate: null });
    expect(res.most_active_agent_id).toBeNull();
    expect(res.cost_by_model).toEqual([]);
    expect(Date.parse(res.period.end) - Date.parse(res.period.start)).toBe(720 * 3_600_000);
  });

  describe('with runs', () => {
    beforeAll(async () => {
      // Two neighbouring intervals: [08:00, 12:00) and [12:00, 16:00).
      runIds.first = await addRun('2026-11-01T11:59:59.999Z', { costUsd: 0.1 });
      firstFinding = (
        await addReview(runIds.first, [
          ['CRITICAL', 'bug'],
          ['CRITICAL', 'security', 'accepted'],
          ['WARNING', 'bug', 'dismissed'],
        ])
      )[0]!;
      runIds.second = await addRun('2026-11-01T12:00:00Z', {
        costUsd: 0.2,
        costEstimated: true,
        model: 'm2',
        skills: [{ id: 's1', name: 'rules' }],
      });
      await addReview(runIds.second, [
        ['WARNING', 'bug', 'accepted'],
        ['SUGGESTION', 'style'],
        ['SUGGESTION', 'style', 'dismissed'],
        ['SUGGESTION', 'security', 'accepted'],
      ]);
      runIds.failed = await addRun('2026-11-01T20:00:00Z', {
        status: 'failed',
        costUsd: null,
        error: MARK,
        durationMs: 99_000,
      });
      await db().insert(t.runTraces).values({ runId: runIds.failed, trace: { log: MARK } });

      // The PR of this run goes away with its repository; the run and its cost stay.
      const gone = await addPr(ws, 73);
      runIds.prGone = await addRun('2026-11-02T01:00:00Z', { prId: gone.pr, costUsd: 0.4, status: 'cancelled' });
      await db().delete(t.repos).where(eq(t.repos.id, gone.repo));
      runIds.foreignPr = await addRun('2026-11-02T02:00:00Z', { prId: otherPr, costUsd: 0.8, model: null });

      // Two agents with one name, both deleted.
      for (const at of ['2026-11-02T03:00:00Z', '2026-11-02T04:00:00Z']) {
        const id = await addAgent(ws, 'Twin');
        await addRun(at, { agentId: id, costUsd: 1.6 });
        await db().delete(t.agents).where(eq(t.agents.id, id));
      }

      // The first run is exactly at the start, these are outside or do not count.
      runIds.atStart = await addRun(FROM, { costUsd: 0.05 });
      await addRun(TO, { costUsd: 1000 });
      await addRun('2026-10-31T23:59:59.999Z', { costUsd: 1000 });
      await addRun('2026-11-01T05:00:00Z', { status: 'running', costUsd: 1000 });
      await addReview(null, [['CRITICAL', 'perf', 'accepted']]);
      const foreign = await addRun('2026-11-01T06:00:00Z', {
        workspaceId: otherWs,
        agentId: otherAgent,
        prId: otherPr,
        costUsd: 1000,
      });
      await addReview(foreign, [['CRITICAL', 'perf', 'accepted']], { workspaceId: otherWs, prId: otherPr });
      // Another workspace's review that names a run of this one.
      await addReview(runIds.first, [['CRITICAL', 'perf', 'accepted']], { workspaceId: otherWs, prId: otherPr });
    });

    it('AC-6: every metric of the agent is identical in both answers', async () => {
      const [dash, one] = [await perf(), await stats()];
      const row = dash.agents.find((a) => a.agent_id === agent)!;
      for (const key of Object.keys(AgentRunMetrics.shape) as (keyof AgentRunMetrics)[]) {
        expect(one[key], key).toBe(row[key]);
      }
      expect(one.period).toEqual({ start: FROM, end: TO });
      expect(dash.period).toEqual(one.period);
      expect(one).toMatchObject({
        runs: 6,
        failed_runs: 1,
        runs_without_cost: 1,
        estimated_cost_usd: 0.2,
        avg_duration_ms: 1000,
        accepted: 3,
        decisions: 5,
        accept_rate: 0.6,
      });
      expect(one.total_cost_usd).toBeCloseTo(1.55, 9);
    });

    it('AC-18..20, AC-25: rows for idle and disabled agents, one deleted group, sums equal the total', async () => {
      const dash = await perf();
      expect(dash.has_finished_runs).toBe(true);
      expect(dash.agents.find((a) => a.agent_id === idle)).toMatchObject({ runs: 0, last_run_at: null });
      expect(dash.agents.some((a) => a.agent_id === otherAgent)).toBe(false);
      expect(dash.deleted_agents).toMatchObject({ runs: 2, total_cost_usd: 3.2 });
      expect(dash.most_active_agent_id).toBe(agent);
      expect(dash.summary.runs).toBe(8);

      const total = dash.summary.total_cost_usd!;
      const sum = (xs: { total_cost_usd: number | null }[]) => xs.reduce((n, x) => n + (x.total_cost_usd ?? 0), 0);
      expect(total).toBeCloseTo(4.75, 9);
      expect(Math.abs(sum([...dash.agents, dash.deleted_agents!]) - total)).toBeLessThan(1e-9);
      expect(Math.abs(sum(dash.cost_by_model) - total)).toBeLessThan(1e-9);
      expect(dash.cost_by_model.map((m) => m.model)).toEqual(['m1', null, 'm2']);
      expect(dash.intervals.reduce((n, i) => n + i.runs, 0)).toBe(8);
    });

    it('AC-32, AC-33: history newest first; a missing or foreign PR is null, the cost stays', async () => {
      const { history } = await stats();
      expect(history.map((r) => r.run_id)).toEqual([
        runIds.foreignPr,
        runIds.prGone,
        runIds.failed,
        runIds.second,
        runIds.first,
        runIds.atStart,
      ]);
      const row = (id: string) => history.find((r) => r.run_id === id);
      expect(row(runIds.foreignPr!)).toMatchObject({ pr_id: null, pr_number: null, cost_usd: 0.8 });
      expect(row(runIds.prGone!)).toMatchObject({
        pr_id: null,
        pr_number: null,
        cost_usd: 0.4,
        status: 'cancelled',
        tokens_in: null,
      });
      expect(row(runIds.failed!)).toMatchObject({ cost_usd: null, tokens_in: null, tokens_out: null });
      expect(row(runIds.first!)).toMatchObject({ pr_id: ownPr, pr_number: 71, tokens_in: 100, findings_count: 3 });
    });

    it('AC-28, AC-29: exact findings per category, severity and interval', async () => {
      const one = await stats();
      expect(one.findings_by_category).toEqual([
        { category: 'bug', count: 3 },
        { category: 'security', count: 2 },
        { category: 'style', count: 2 },
      ]);
      expect(one.intervals).toHaveLength(12);
      expect(one.intervals.map((i) => [i.runs, i.critical, i.warning, i.suggestion]).slice(0, 6)).toEqual([
        [1, 0, 0, 0],
        [0, 0, 0, 0],
        [1, 2, 1, 0],
        [1, 0, 1, 3],
        [0, 0, 0, 0],
        [1, 0, 0, 0],
      ]);
      const inHistory = one.history.reduce((n, r) => n + r.findings_count, 0);
      expect(inHistory).toBe(7);
      expect(one.findings_by_category.reduce((n, c) => n + c.count, 0)).toBe(inHistory);
      expect(one.intervals.reduce((n, i) => n + i.critical + i.warning + i.suggestion, 0)).toBe(inHistory);
    });

    it('AC-31: skills come from the saved record', async () => {
      expect((await stats()).skills).toEqual({
        runs_with_data: 1,
        items: [{ id: 's1', name: 'rules', runs: 1, share: 1 }],
      });
    });

    it('AC-30: the skills of a run are saved only within its workspace', async () => {
      const repo = new ReviewRepository(db());
      const run = await addRun('2026-10-01T00:00:00Z');
      const saved = async () =>
        (await db().select({ skills: t.agentRuns.skills }).from(t.agentRuns).where(eq(t.agentRuns.id, run)))[0]!.skills;
      const skills = [{ id: 's1', name: 'rules' }];
      await repo.saveRunSkills(otherWs, run, skills);
      expect(await saved()).toBeNull();
      await repo.saveRunSkills(ws, run, skills);
      expect(await saved()).toEqual(skills);
    });

    it('SPEC-09 AC-43: the history shows the number saved with a CI run', async () => {
      const id = await addAgent(ws, 'CI agent');
      // Outside the common period, so the other cases do not see it.
      const at = '2026-09-01T10:00:00Z';
      const ci = await addRun(at, { agentId: id, prId: null, source: 'ci', findingsCount: 7 });
      const { history } = await stats(id, 'from=2026-09-01T00:00:00Z&to=2026-09-02T00:00:00Z');
      expect(history).toEqual([
        expect.objectContaining({ run_id: ci, source: 'ci', findings_count: 7, pr_id: null }),
      ]);
    });

    it('AC-44: an agent of another workspace or an unknown one → 404', async () => {
      expect((await get(`/agents/${otherAgent}/stats`)).statusCode).toBe(404);
      expect((await get('/agents/00000000-0000-4000-8000-0000000000aa/stats')).statusCode).toBe(404);
    });

    it('AC-43: a decision made between two reads is in the second one', async () => {
      const before = await stats();
      await db().update(t.findings).set({ acceptedAt: new Date() }).where(eq(t.findings.id, firstFinding));
      const after = await stats();
      expect([after.accepted, after.decisions]).toEqual([before.accepted + 1, before.decisions + 1]);
      expect((await perf()).summary.decisions).toBe(after.decisions);
      await db().update(t.findings).set({ acceptedAt: null }).where(eq(t.findings.id, firstFinding));
    });

    it('AC-42: both reads change nothing and call no model and no GitHub', async () => {
      const snapshot = async () => ({
        runs: await db().select().from(t.agentRuns).orderBy(t.agentRuns.id),
        reviews: await db().select().from(t.reviews).orderBy(t.reviews.id),
        findings: await db().select().from(t.findings).orderBy(t.findings.id),
        rest: await db().execute(
          sql`select (select count(*) from run_traces) traces, (select count(*) from agents) agents, (select count(*) from pull_requests) prs, (select count(*) from repos) repos`,
        ),
      });
      const before = await snapshot();
      await perf();
      await stats();
      expect(await snapshot()).toEqual(before);
      expect(llm.calls).toHaveLength(0);
      expect(githubCalls).toEqual([]);
    });

    it('Security: no text of findings, prompts, traces or run errors in the answers', async () => {
      for (const url of [`/agents/performance?${RANGE}`, `/agents/${agent}/stats?${RANGE}`]) {
        const res = await get(url);
        expect(res.statusCode).toBe(200);
        expect(res.body).not.toContain(MARK);
      }
    });

    it('AC-5: invalid periods → 422 on both routes; exactly 367 × 24 h passes', async () => {
      const bad = [
        `from=${FROM}`,
        `to=${TO}`,
        `period=1d&${RANGE}`,
        `period=30d&from=${FROM}`,
        `from=${TO}&to=${FROM}`,
        `from=${FROM}&to=${FROM}`,
        'from=2025-01-01T00:00:00.000Z&to=2026-01-03T00:00:00.001Z',
        'from=2026-11-01&to=2026-11-02',
        'from=&to=',
        'from=0000-01-01T00:00:00Z&to=0000-02-01T00:00:00Z',
        'period=7d',
      ];
      for (const base of ['/agents/performance', `/agents/${agent}/stats`]) {
        for (const query of bad) expect((await get(`${base}?${query}`)).statusCode, `${base}?${query}`).toBe(422);
        const ok = await get(`${base}?from=2025-01-01T00:00:00Z&to=2026-01-03T00:00:00Z`);
        expect(ok.statusCode).toBe(200);
        expect((await get(`${base}?period=1d`)).statusCode).toBe(200);
      }
      expect((await get('/agents/not-a-uuid/stats')).statusCode).toBe(422);
      const offset = await perf(`from=${encodeURIComponent('2026-11-01T02:00:00+02:00')}&to=${TO}`);
      expect(offset.period.start).toBe(FROM);
    });

    it('AC-5: an old range is a valid one without runs; the first accepted moment is the start of year 1', async () => {
      for (const query of [
        'from=1960-01-01T00:00:00.000Z&to=1960-01-31T00:00:00.000Z',
        'from=0001-01-01T00:00:00.000Z&to=0001-01-31T00:00:00.000Z',
      ]) {
        expect((await perf(query)).summary.runs).toBe(0);
        expect((await stats(agent, query)).runs).toBe(0);
      }
      const below = 'from=0001-01-01T00:00:00%2B01:00&to=0001-01-31T00:00:00Z';
      expect((await get(`/agents/performance?${below}`)).statusCode).toBe(422);
      expect((await get(`/agents/${agent}/stats?${below}`)).statusCode).toBe(422);
    });

    it('Performance: the number of statements does not grow with the agents', async () => {
      const statements: string[] = [];
      const client = postgres(pg.url, { max: 2 });
      const logged = drizzle(client, { schema, logger: { logQuery: (q) => void statements.push(q) } });
      const counted = await buildApp({ config: config(), db: logged, overrides });
      const measure = async (url: string) => {
        statements.length = 0;
        expect((await counted.inject({ method: 'GET', url })).statusCode).toBe(200);
        return statements.filter((q) => /^select/i.test(q)).length;
      };
      const urls = [`/agents/performance?${RANGE}`, `/agents/${agent}/stats?${RANGE}`];
      await measure(urls[0]!); // the first request also reads the workspace and the user
      const few = [await measure(urls[0]!), await measure(urls[1]!)];
      expect(few).toEqual([3, 3]);
      for (let i = 0; i < 40; i += 1) {
        const id = await addAgent(ws, `Extra ${i}`);
        await addReview(await addRun('2026-11-02T05:00:00Z', { agentId: id }), [['WARNING', 'bug']]);
      }
      expect((await perf()).agents.length).toBeGreaterThanOrEqual(42);
      expect([await measure(urls[0]!), await measure(urls[1]!)]).toEqual(few);
      await counted.close();
      await client.end();
    });
  });
});
