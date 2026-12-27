import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { FastifyInstance } from 'fastify';
import type {
  EvalAgentView,
  EvalCaseSnapshot,
  EvalCaseView,
  EvalComparison,
  EvalConfig,
  EvalDashboard,
  EvalExpectation,
  EvalRunDetail,
  Finding,
} from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { MockGitHubClient, MockSecretsProvider } from '../src/adapters/mocks.js';
import type { Db } from '../src/db/client.js';
import { schema } from '../src/db/schema.js';
import * as t from '../src/db/schema.js';
import { seed, DEFAULT_WORKSPACE_NAME } from '../src/db/seed.js';
import { contentKeyOf } from '../src/modules/evals/content.domain.js';
import { scoreRun, scoreTrial } from '../src/modules/evals/scoring.domain.js';

/** SPEC-11: the read-only eval routes against a real Postgres. Rows are inserted directly. */

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

type CaseRow = typeof t.evalCases.$inferSelect;
type RunValues = typeof t.evalRuns.$inferInsert;
type Trial = Partial<typeof t.evalRunResults.$inferInsert>;

const MUST_FIND: EvalExpectation = {
  type: 'must_find',
  file: 'a.ts',
  start_line: 1,
  end_line: 3,
  severity: 'CRITICAL',
  category: 'bug',
};
const finding = (line: number): Finding => ({
  id: `f${line}`,
  severity: 'WARNING',
  category: 'bug',
  title: 'T',
  file: 'a.ts',
  start_line: line,
  end_line: line,
  rationale: 'R',
  confidence: 1,
});
const FOUND: Trial = { status: 'done', findings: [finding(2)], costUsd: 0.1 };
const MISSED: Trial = { status: 'done', findings: [], costUsd: 0.1 };
const FAILED: Trial = { status: 'failed', error: 'timeout', costIncomplete: true };
const WAITING: Trial = { status: 'waiting' };

d('eval views (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let ws: string;
  let otherWs: string;
  const queries: string[] = [];

  const db = () => pg.handle.db;
  async function get<T>(url: string): Promise<T> {
    const res = await app.inject({ method: 'GET', url });
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  }
  const status = async (url: string) => (await app.inject({ method: 'GET', url })).statusCode;
  const view = (agentId: string, query = '') => get<EvalAgentView>(`/agents/${agentId}/evals${query}`);
  const dashboard = (limit = 20) => get<EvalDashboard>(`/eval/dashboard?limit=${limit}`);

  async function addAgent(name: string, workspaceId = ws): Promise<string> {
    const [row] = await db()
      .insert(t.agents)
      .values({ workspaceId, name, provider: 'openrouter', model: 'm1', systemPrompt: 'Review it.' })
      .returning();
    return row!.id;
  }
  const agentConfig = (over: Partial<EvalConfig> = {}): EvalConfig => ({
    provider: 'openrouter',
    model: 'm1',
    strategy: 'single-pass',
    system_prompt: 'Review it.',
    skills: [],
    ...over,
  });
  async function addCase(
    agentId: string,
    name: string,
    over: Partial<typeof t.evalCases.$inferInsert> = {},
  ): Promise<CaseRow> {
    const [row] = await db()
      .insert(t.evalCases)
      .values({
        workspaceId: ws,
        agentId,
        name,
        inputDiff: `diff of ${name}`,
        inputMeta: { title: null, description: null },
        expectedOutput: [MUST_FIND],
        ...over,
      })
      .returning();
    return row!;
  }
  const snapshotOf = (row: CaseRow): EvalCaseSnapshot => {
    const content = {
      input_diff: row.inputDiff,
      input_meta: row.inputMeta!,
      expected_output: row.expectedOutput!,
    };
    return { case_id: row.id, content_key: contentKeyOf(content), name: row.name, ...content };
  };
  /** `results` has the trials of each case, in the order of the cases. */
  async function addRun(
    agentId: string,
    at: string,
    results: [CaseRow, Trial[]][],
    over: Partial<RunValues> = {},
  ): Promise<string> {
    const cases = results.map(([row]) => snapshotOf(row));
    const trials = results[0]![1].length;
    const rows = results.flatMap(([, list], i) =>
      list.map((trial, n) => ({
        caseId: cases[i]!.case_id,
        contentKey: cases[i]!.content_key,
        trial: n + 1,
        ...trial,
        passed:
          trial.status === 'done'
            ? scoreTrial(cases[i]!.expected_output, trial.findings ?? []).passed
            : null,
      })),
    );
    const values: RunValues = {
      workspaceId: ws,
      agentId,
      kind: 'full',
      status: 'done',
      ranAt: new Date(at),
      finishedAt: new Date(Date.parse(at) + 5000),
      agentVersion: 1,
      config: agentConfig(),
      cases,
      datasetVersion: over.kind === 'case' ? null : 1,
      datasetKey: over.kind === 'case' ? null : 'key',
      trials,
      scoringVersion: 1,
      ...over,
    };
    if (values.status === 'done' || values.status === 'partial') {
      values.score = scoreRun(
        cases,
        trials,
        rows.map((r) => ({
          case_id: r.caseId,
          trial: r.trial,
          status: r.status ?? 'waiting',
          findings: r.findings ?? [],
          dropped: r.dropped ?? [],
        })),
      );
    }
    const [run] = await db().insert(t.evalRuns).values(values).returning({ id: t.evalRuns.id });
    await db()
      .insert(t.evalRunResults)
      .values(rows.map((r) => ({ ...r, runId: run!.id })));
    return run!.id;
  }

  beforeAll(async () => {
    pg = await startPg();
    await seed(db());
    const counted = drizzle(pg.handle.sql, {
      schema,
      logger: { logQuery: (query) => queries.push(query) },
    }) as Db;
    app = await buildApp({
      config: loadConfig({
        ...process.env,
        NODE_ENV: 'test',
        LOG_LEVEL: 'silent',
      } as NodeJS.ProcessEnv),
      db: counted,
      overrides: { secrets: new MockSecretsProvider(), github: new MockGitHubClient() },
    });
    const [own] = await db()
      .select()
      .from(t.workspaces)
      .where(eq(t.workspaces.name, DEFAULT_WORKSPACE_NAME));
    ws = own!.id;
    const [other] = await db().insert(t.workspaces).values({ name: 'other-tenant' }).returning();
    otherWs = other!.id;
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  describe('history of one agent', () => {
    let agent: string;
    let one: CaseRow;
    let two: CaseRow;
    const ids: Record<string, string> = {};

    beforeAll(async () => {
      agent = await addAgent('History');
      one = await addCase(agent, 'one');
      two = await addCase(agent, 'two');
      // Outside the 30 days before the later runs, but comparable with them.
      ids.old = await addRun(agent, '2026-01-01T00:00:00Z', [[one, [FOUND]], [two, [FOUND]]]);
      ids.done = await addRun(
        agent,
        '2026-03-01T00:00:00Z',
        [
          [one, [{ ...FOUND, dropped: [{ finding: finding(90), reason: 'not in the diff' }] }]],
          [two, [{ ...MISSED, costUsd: 0.3, costEstimated: true }]],
        ],
        { agentVersion: 2 },
      );
      ids.partial = await addRun(
        agent,
        '2026-03-02T00:00:00Z',
        [[one, [FOUND]], [two, [FAILED]]],
        { status: 'partial', reason: 'trials_failed' },
      );
      ids.cancelled = await addRun(
        agent,
        '2026-03-03T00:00:00Z',
        [[one, [WAITING]], [two, [WAITING]]],
        { status: 'cancelled', reason: 'cancelled' },
      );
      ids.caseRun = await addRun(agent, '2026-03-04T00:00:00Z', [[one, [MISSED]]], { kind: 'case' });
    });

    it('AC-19, AC-51: all full runs, newest first; a case run is in no list', async () => {
      const res = await view(agent);
      expect(res.runs.map((r) => r.id)).toEqual([ids.cancelled, ids.partial, ids.done, ids.old]);
      expect(res).toMatchObject({ period: null, has_runs: true, running: null });
      expect(res.trend.map((p) => p.run_id)).toEqual([ids.old, ids.done]);
      const [cancelled, partial, done] = res.runs;
      expect(cancelled).toMatchObject({ score: null, reason: 'cancelled', cost_usd: null, trials_total: 2 });
      expect(partial).toMatchObject({
        reason: 'trials_failed',
        trials_finished: 1,
        trials_failed: 1,
        trials_without_cost: 1,
        cost_usd: 0.1,
        score: { traces_passed: 1, traces_total: 2 },
      });
      expect(done).toMatchObject({
        provider: 'openrouter',
        model: 'm1',
        duration_ms: 5000,
        dropped_citations: 1,
        cost_estimated: true,
        score: { recall: 0.5, precision: 1, citation_accuracy: 0.5 },
      });
      expect(done!.cost_usd).toBeCloseTo(0.4, 9);
    });

    it('AC-52, AC-53: the delta and the banner use a comparable run outside the period', async () => {
      const res = await view(agent, '?from=2026-02-28T00:00:00Z&to=2026-03-30T00:00:00Z');
      expect(res.period).toEqual({ start: '2026-02-28T00:00:00.000Z', end: '2026-03-30T00:00:00.000Z' });
      expect(res.runs.map((r) => r.id)).toEqual([ids.cancelled, ids.partial, ids.done]);
      expect(res.trend).toHaveLength(1);
      expect(res.current?.id).toBe(ids.done);
      expect(res.delta).toMatchObject({ recall: -0.5, precision: 0, citation_accuracy: -0.5 });
      expect(res.alert).toEqual({
        metrics: [
          { metric: 'recall', points: 50 },
          { metric: 'citation_accuracy', points: 50 },
        ],
        from_version: 1,
        to_version: 2,
        cases: ['two'],
      });
    });

    it('AC-75: runs outside the period are still known', async () => {
      const res = await view(agent, '?from=2025-01-01T00:00:00Z&to=2025-01-02T00:00:00Z');
      expect(res).toMatchObject({ has_runs: true, runs: [], trend: [], current: null, delta: null, alert: null });
    });

    it('AC-16, AC-17: the last complete result of a case, a case run included', async () => {
      const res = await view(agent);
      // `one`: the case run is newer than the partial run; `two`: its trial failed later.
      expect(res.cases).toMatchObject([
        { id: one.id, state: 'failed', got: [0, 0], last_run_id: ids.caseRun, severity: 'CRITICAL' },
        { id: two.id, state: 'failed', got: [0, 0], last_run_id: ids.done },
      ]);
      expect(res.cases_passed).toBe(0);
    });

    it('AC-47, AC-48: the dashboard has the latest done and the newest run', async () => {
      const res = await dashboard();
      const row = res.agents.find((a) => a.agent.id === agent)!;
      expect(row).toMatchObject({
        cases_total: 2,
        latest_done: { id: ids.done },
        newest: { id: ids.cancelled, status: 'cancelled' },
        recall: [1, 0.5],
      });
      // The last done run has two known costs, 0.1 and 0.3.
      expect(row.estimate).toEqual({ avg_trial_cost_usd: expect.closeTo(0.2, 9), estimated: true });
      const own = res.runs.filter((r) => r.agent_id === agent).map((r) => r.id);
      expect(own).toEqual([ids.cancelled, ids.partial, ids.done, ids.old]);
      expect(res.has_more).toBe(false);
      const short = await dashboard(2);
      expect(short.runs.map((r) => r.id)).toEqual(res.runs.slice(0, 2).map((r) => r.id));
      expect(short.has_more).toBe(true);
    });

    it('AC-54, AC-55: details from the snapshot; a deleted case stays readable', async () => {
      const gone = await addCase(agent, 'gone');
      const runId = await addRun(agent, '2026-02-01T00:00:00Z', [[gone, [FOUND, FAILED]]], {
        status: 'cancelled',
      });
      await db().delete(t.evalCases).where(eq(t.evalCases.id, gone.id));
      const deleted = await get<EvalRunDetail>(`/eval-runs/${runId}`);
      expect(deleted.run).toMatchObject({ id: runId, status: 'cancelled', score: null });
      expect(deleted.cases).toMatchObject([
        {
          exists: false,
          state: 'incomplete',
          passed_trials: 1,
          case: { name: 'gone', input_diff: 'diff of gone' },
          trials: [
            { trial: 1, passed: true, expectations: ['found'], findings: [{ match: 'correct' }] },
            { trial: 2, passed: null, error: 'timeout', cost_incomplete: true },
          ],
        },
      ]);
      const detail = await get<EvalRunDetail>(`/eval-runs/${ids.done}`);
      expect(detail.config).toEqual(agentConfig());
      expect(detail.cases).toMatchObject([
        { exists: true, state: 'passed', trials: [{ dropped: [{ reason: 'not in the diff' }] }] },
        { exists: true, state: 'failed', trials: [{ expectations: ['missed'], cost_usd: 0.3 }] },
      ]);
      await db().delete(t.evalRuns).where(eq(t.evalRuns.id, runId));
    });

    it('AC-60 to AC-64: compares two runs, the older one on the left', async () => {
      const res = await get<EvalComparison>(`/eval-runs/compare?a=${ids.done}&b=${ids.old}`);
      expect(res).toMatchObject({
        left: { run: { id: ids.old }, differs_from_agent: false, skills_differ_from_agent: false },
        right: { run: { id: ids.done } },
        reasons: [],
        delta: { recall: -0.5 },
      });
      expect(res.cases.map((c) => [c.name, c.changed, c.in_both])).toEqual([
        ['one', false, true],
        ['two', true, true],
      ]);
      const partial = await get<EvalComparison>(`/eval-runs/compare?a=${ids.done}&b=${ids.partial}`);
      expect(partial).toMatchObject({ reasons: ['incomplete'], delta: null });
    });

    it('AC-60: refuses runs that cannot be put side by side', async () => {
      const compare = (a: string, b: string) => status(`/eval-runs/compare?a=${a}&b=${b}`);
      const foreign = await addAgent('Second agent');
      const foreignRun = await addRun(foreign, '2026-01-01T00:00:00Z', [
        [await addCase(foreign, 'x'), [FOUND]],
      ]);
      expect(await compare(ids.done!, foreignRun)).toBe(422);
      expect(await compare(ids.done!, ids.done!)).toBe(422);
      expect(await compare(ids.done!, ids.cancelled!)).toBe(422);
      expect(await compare(ids.done!, ids.caseRun!)).toBe(422);
      expect(await status(`/eval-runs/compare?a=${ids.done}`)).toBe(422);
    });
  });

  it('AC-17: an edited case is marked, and not after it was edited back', async () => {
    const agent = await addAgent('Edits');
    const [kept, never, broken] = [
      await addCase(agent, 'kept'),
      await addCase(agent, 'never'),
      await addCase(agent, 'broken'),
    ];
    const runId = await addRun(
      agent,
      '2026-01-01T00:00:00Z',
      [[kept, [FOUND, { ...FOUND, findings: [finding(1), finding(8)] }]], [broken, [FOUND, WAITING]]],
      { status: 'partial' },
    );
    const before = await view(agent);
    expect(before.cases).toMatchObject([
      { state: 'passed', got: [1, 2], changed: false, last_run_id: runId },
      { state: 'never_run', got: null, last_run_id: null },
      { state: 'incomplete', got: null, last_run_id: runId },
    ]);
    expect(before.cases_passed).toBe(1);

    const setDiff = (inputDiff: string) =>
      db().update(t.evalCases).set({ inputDiff }).where(eq(t.evalCases.id, kept.id));
    await setDiff('edited');
    const edited = await view(agent);
    expect(edited.cases[0]).toMatchObject({ state: 'passed', changed: true });
    expect(edited.cases_passed).toBe(0);
    const form = await get<EvalCaseView>(`/eval-cases/${kept.id}`);
    expect(form).toMatchObject({
      case: { id: kept.id, agent_id: agent, input_diff: 'edited' },
      last_result: {
        run_id: runId,
        changed: true,
        result: { exists: true, passed_trials: 2, case: { input_diff: kept.inputDiff } },
      },
    });
    expect(form.last_result!.result.trials).toHaveLength(2);
    expect(await get<EvalCaseView>(`/eval-cases/${broken.id}`)).toMatchObject({ last_result: null });
    expect(await get<EvalCaseView>(`/eval-cases/${never.id}`)).toMatchObject({ last_result: null });

    await setDiff(kept.inputDiff);
    expect((await view(agent)).cases_passed).toBe(1);
  });

  it('P4, AC-19: a case run in progress is only `running` and gives no result yet', async () => {
    const agent = await addAgent('Running');
    const row = await addCase(agent, 'r');
    const runId = await addRun(agent, '2026-01-01T00:00:00Z', [[row, [FOUND]]], {
      kind: 'case',
      status: 'running',
      finishedAt: null,
    });
    const res = await view(agent);
    expect(res).toMatchObject({ running: { id: runId, duration_ms: null }, runs: [], has_runs: false });
    expect(res.cases[0]!.state).toBe('never_run');
    const own = (await dashboard()).agents.find((a) => a.agent.id === agent);
    expect(own).toMatchObject({ newest: null, latest_done: null, recall: [] });
  });

  it('AC-17, AC-25: an id in upper case gives the same answers', async () => {
    const agent = await addAgent('Upper case');
    const row = await addCase(agent, 'u');
    await addRun(agent, '2026-01-01T00:00:00Z', [[row, [FOUND]]]);
    const lower = await get<EvalCaseView>(`/eval-cases/${row.id}`);
    // Postgres compares uuids without case, a Map in memory does not.
    expect(lower.last_result).toMatchObject({ result: { exists: true } });
    expect(await get<EvalCaseView>(`/eval-cases/${row.id.toUpperCase()}`)).toEqual(lower);
    const estimate = (await view(agent.toUpperCase())).estimate;
    expect(estimate).toEqual({ avg_trial_cost_usd: 0.1, estimated: false });
  });

  it('AC-25: the estimate needs a done full run with the present model', async () => {
    const agent = await addAgent('Estimate');
    const row = await addCase(agent, 'e');
    await addRun(agent, '2026-01-01T00:00:00Z', [[row, [{ ...FOUND, costUsd: 0.5 }]]]);
    // Newer, but with another model, of one case, not done.
    await addRun(agent, '2026-01-02T00:00:00Z', [[row, [FOUND]]], { config: agentConfig({ model: 'm2' }) });
    await addRun(agent, '2026-01-03T00:00:00Z', [[row, [FOUND]]], { kind: 'case' });
    await addRun(agent, '2026-01-04T00:00:00Z', [[row, [FOUND]]], { status: 'partial' });
    expect((await view(agent)).estimate).toEqual({ avg_trial_cost_usd: 0.5, estimated: false });
    // A part of a cost is left out of the average.
    await addRun(agent, '2026-01-05T00:00:00Z', [
      [row, [{ ...FOUND, costUsd: 0.2 }, { ...FOUND, costUsd: 0.01, costIncomplete: true }]],
    ]);
    expect((await view(agent)).estimate).toEqual({ avg_trial_cost_usd: 0.2, estimated: false });
    await db().update(t.agents).set({ model: 'm3' }).where(eq(t.agents.id, agent));
    expect((await view(agent)).estimate).toEqual({ avg_trial_cost_usd: null, estimated: false });
  });

  it('AC-56, AC-65: a changed skill text changes the configuration', async () => {
    const agent = await addAgent('Skilled');
    const [skill] = await db()
      .insert(t.skills)
      .values({
        workspaceId: ws,
        name: 'rules',
        description: 'd',
        type: 'custom',
        source: 'manual',
        body: 'Old.',
        enabled: true,
      })
      .returning();
    await db().insert(t.agentSkills).values({ agentId: agent, skillId: skill!.id, order: 0 });
    const sent = (body: string) =>
      agentConfig({ skills: [{ id: skill!.id, name: 'rules', text: `### rules\n${body}` }] });
    const row = await addCase(agent, 's');
    expect((await view(agent)).config_changed).toBe(false);
    const first = await addRun(agent, '2026-01-01T00:00:00Z', [[row, [FOUND]]], { config: sent('Older.') });
    const second = await addRun(agent, '2026-01-02T00:00:00Z', [[row, [FOUND]]], { config: sent('Old.') });
    expect((await view(agent)).config_changed).toBe(false);
    expect(await get<EvalComparison>(`/eval-runs/compare?a=${first}&b=${second}`)).toMatchObject({
      left: { differs_from_agent: false, skills_differ_from_agent: true },
      right: { differs_from_agent: false, skills_differ_from_agent: false },
      only_skills_changed: true,
      skill_changes: [{ name: 'rules', change: 'text' }],
    });
    // A linked skill of another workspace is not sent, as in the launch.
    const [foreign] = await db()
      .insert(t.skills)
      .values({ workspaceId: otherWs, name: 'x', description: 'd', type: 'custom', source: 'manual', body: 'X.' })
      .returning();
    await db().insert(t.agentSkills).values({ agentId: agent, skillId: foreign!.id, order: 1 });
    expect((await view(agent)).config_changed).toBe(false);

    await db().update(t.skills).set({ body: 'New.' }).where(eq(t.skills.id, skill!.id));
    expect((await view(agent)).config_changed).toBe(true);
    // A disabled skill is not sent.
    await db().update(t.skills).set({ body: 'Old.', enabled: false }).where(eq(t.skills.id, skill!.id));
    expect((await view(agent)).config_changed).toBe(true);
  });

  it('AC-60, AC-76: data of another workspace is not found', async () => {
    const own = await addAgent('Own');
    const ownRun = await addRun(own, '2026-01-01T00:00:00Z', [[await addCase(own, 'o'), [FOUND]]]);
    const foreign = await addAgent('Foreign', otherWs);
    const row = await addCase(foreign, 'f', { workspaceId: otherWs });
    const foreignRun = await addRun(foreign, '2026-01-01T00:00:00Z', [[row, [FOUND]]], {
      workspaceId: otherWs,
    });
    expect(await status(`/agents/${foreign}/evals`)).toBe(404);
    expect(await status(`/eval-cases/${row.id}`)).toBe(404);
    expect(await status(`/eval-runs/${foreignRun}`)).toBe(404);
    expect(await status(`/eval-runs/compare?a=${ownRun}&b=${foreignRun}`)).toBe(404);
    expect(await status(`/eval-runs/compare?a=${foreignRun}&b=${ownRun}`)).toBe(404);
    expect(await status(`/eval-runs/${randomUUID()}`)).toBe(404);
    const res = await dashboard(100);
    expect(res.agents.some((a) => a.agent.id === foreign)).toBe(false);
    expect(res.runs.some((r) => r.id === foreignRun)).toBe(false);
  });

  it('answers 422 for a wrong limit, period or id', async () => {
    expect(await status('/eval/dashboard?limit=0')).toBe(422);
    expect(await status(`/agents/${randomUUID()}/evals?period=7d`)).toBe(422);
    expect(await status('/eval-runs/x')).toBe(422);
  });

  it('Performance: the number of queries of /eval does not grow with agents and runs', async () => {
    const countQueries = async () => {
      queries.length = 0;
      await dashboard();
      return queries.length;
    };
    await db().delete(t.agents).where(eq(t.agents.workspaceId, ws));
    const first = await addAgent('Agent 0');
    const row = await addCase(first, 'c0');
    await addRun(first, '2026-01-01T00:00:00Z', [[row, [FOUND]]]);
    const small = await countQueries();
    // the logger sees the queries of the app
    expect(small).toBeGreaterThan(0);

    for (let a = 1; a < 5; a++) {
      const id = await addAgent(`Agent ${a}`);
      const own = await addCase(id, `c${a}`);
      for (let n = 0; n < 7; n++) await addRun(id, `2026-02-0${n + 1}T00:00:00Z`, [[own, [FOUND]]]);
    }
    for (let n = 1; n < 3; n++) await addRun(first, `2026-03-0${n}T00:00:00Z`, [[row, [FOUND]]]);
    expect(await countQueries()).toBe(small);
    const res = await dashboard();
    expect([res.agents.length, res.runs.length, res.has_more]).toEqual([5, 20, true]);
    expect((await dashboard(30)).runs).toHaveLength(30);
  });
});
