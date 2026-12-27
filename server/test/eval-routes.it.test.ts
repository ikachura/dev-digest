// Covers:
// AC-26: no cases, a run in progress and no API key are a 409 with the reason, in this order, and save no run
// AC-34: "Run all agents" starts the ready agent, names the refused ones with the reason, leaves out disabled ones
// AC-35: eval runs add no reviews, findings or agent_runs and leave Agent Performance as it was
// AC-65: make-current saves the run's provider, model, strategy and prompt as a new version, keeps old ones and skills
// AC-76: every route of the evals module answers 404 for another workspace and changes nothing
// AC-71: the tables, columns and indexes of the eval migrations exist
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { asc, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Review, StructuredRequest, StructuredResult } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';
import { AgentsRepository } from '../src/modules/agents/repository.js';
import * as t from '../src/db/schema.js';

const d = (await dockerAvailable()) ? describe : describe.skip;

const PATCH = `@@ -10,2 +10,3 @@
   port: 3000,
+  key: "x",
   url: y,`;
const DIFF = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
${PATCH}`;
const REVIEW: Review = {
  verdict: 'request_changes',
  summary: 'A key.',
  score: 65,
  findings: [
    {
      id: 'f-1',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Hardcoded key',
      file: 'src/a.ts',
      start_line: 11,
      end_line: 11,
      rationale: 'r',
      confidence: 1,
    },
  ],
};
const CASE = {
  name: 'Key',
  input_diff: DIFF,
  input_meta: { title: null, description: null },
  expected_output: [],
};

/** Answers at once, or only after `release()` when it was made to wait. */
class GateLLM extends MockLLMProvider {
  release: () => void = () => undefined;
  private gate = Promise.resolve();

  constructor() {
    super('openai', { structured: REVIEW });
  }

  wait(): void {
    this.gate = new Promise((resolve) => (this.release = resolve));
  }

  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    await this.gate;
    return super.completeStructured(req);
  }
}

d('SPEC-11 eval routes (Testcontainers pg)', () => {
  let pg: PgFixture;
  let db: PgFixture['handle']['db'];
  let seq = 0;
  /** The workspace of the requests. */
  let current: string;
  const apps: FastifyInstance[] = [];

  beforeAll(async () => {
    pg = await startPg();
    db = pg.handle.db;
  });
  afterAll(async () => {
    for (const app of apps) await app.close();
    await pg?.stop();
  });

  /** An app of its own in a workspace of its own. Only `openrouter` has a model; no provider has a key. */
  async function setup() {
    current = await newWorkspace();
    const llm = new GateLLM();
    const app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv),
      db,
      overrides: {
        secrets: new MockSecretsProvider(),
        auth: {
          currentUser: async () => ({ id: 'u', email: 'you@local', name: 'You' }),
          currentWorkspace: async () => ({ id: current, name: 'w' }),
        },
        llm: { openrouter: llm },
      },
    });
    apps.push(app);
    return { app, llm, ws: current };
  }

  async function newWorkspace(): Promise<string> {
    const [row] = await db.insert(t.workspaces).values({ name: `w${seq++}` }).returning();
    return row!.id;
  }

  async function newAgent(
    ws: string,
    over: Partial<typeof t.agents.$inferInsert> & { cases?: number } = {},
  ) {
    const { cases = 1, ...values } = over;
    const [agent] = await db
      .insert(t.agents)
      .values({
        workspaceId: ws,
        name: `Agent ${seq++}`,
        provider: 'openrouter',
        model: 'm',
        systemPrompt: 'Review it.',
        ...values,
      })
      .returning();
    for (let i = 0; i < cases; i++) await newCase(ws, agent!.id);
    return agent!;
  }

  async function newCase(ws: string, agentId: string) {
    const [row] = await db
      .insert(t.evalCases)
      .values({
        workspaceId: ws,
        agentId,
        name: CASE.name,
        inputDiff: CASE.input_diff,
        inputMeta: CASE.input_meta,
        expectedOutput: CASE.expected_output,
      })
      .returning();
    return row!;
  }

  async function newFinding(ws: string, agentId: string) {
    const n = seq++;
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId: ws, owner: 'acme', name: `r${n}`, fullName: `acme/r${n}` })
      .returning();
    const [pull] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws,
        repoId: repo!.id,
        number: n,
        title: 'Add a key',
        author: 'dev',
        branch: 'b',
        base: 'main',
        headSha: 'sha',
      })
      .returning();
    await db.insert(t.prFiles).values({ prId: pull!.id, path: 'src/a.ts', patch: PATCH });
    const [run] = await db
      .insert(t.agentRuns)
      .values({
        workspaceId: ws,
        prId: pull!.id,
        agentId,
        status: 'done',
        source: 'local',
        costUsd: 0.5,
      })
      .returning();
    const [review] = await db
      .insert(t.reviews)
      .values({ workspaceId: ws, prId: pull!.id, agentId, runId: run!.id, kind: 'review' })
      .returning();
    const [finding] = await db
      .insert(t.findings)
      .values({
        reviewId: review!.id,
        file: 'src/a.ts',
        startLine: 11,
        endLine: 11,
        severity: 'CRITICAL',
        category: 'security',
        title: 'Hardcoded key',
        rationale: 'r',
        confidence: 1,
        acceptedAt: new Date(),
      })
      .returning();
    return { prId: pull!.id, findingId: finding!.id };
  }

  const post = (app: FastifyInstance, url: string, payload?: object) =>
    app.inject({ method: 'POST', url, payload });
  const runsOf = (agentId: string) =>
    db.select().from(t.evalRuns).where(eq(t.evalRuns.agentId, agentId));
  const ended = (runId: string) =>
    vi.waitFor(
      async () => {
        const [run] = await db.select().from(t.evalRuns).where(eq(t.evalRuns.id, runId));
        expect(run!.status).not.toBe('running');
        return run!;
      },
      { timeout: 10_000, interval: 10 },
    );
  const refusal = (reason: string) => [409, 'eval_run_refused', { reason }];
  const answer = (res: Awaited<ReturnType<typeof post>>) => [
    res.statusCode,
    res.json().error?.code,
    res.json().error?.details,
  ];

  it('AC-26: refuses in the order no cases, run in progress, no key, and saves no run', async () => {
    const { app, llm, ws } = await setup();
    // `openai` has no key and no mock
    const empty = await newAgent(ws, { provider: 'openai', cases: 0 });
    const keyless = await newAgent(ws, { provider: 'openai' });
    const [keylessCase] = await db
      .select()
      .from(t.evalCases)
      .where(eq(t.evalCases.agentId, keyless.id));

    expect(answer(await post(app, `/agents/${empty.id}/eval-runs`, { trials: 1 }))).toEqual(
      refusal('no_cases'),
    );
    for (const url of [`/agents/${keyless.id}/eval-runs`, `/eval-cases/${keylessCase!.id}/run`]) {
      expect(answer(await post(app, url, { trials: 1 }))).toEqual(refusal('no_api_key'));
    }
    expect([await runsOf(empty.id), await runsOf(keyless.id)]).toEqual([[], []]);

    const busy = await newAgent(ws);
    const [busyCase] = await db.select().from(t.evalCases).where(eq(t.evalCases.agentId, busy.id));
    const full = { url: `/agents/${busy.id}/eval-runs`, payload: { trials: 1 } };
    const single = { url: `/eval-cases/${busyCase!.id}/run`, payload: undefined };
    // a case run blocks a full run and the other way round
    for (const [first, second] of [
      [single, full],
      [full, single],
    ] as const) {
      llm.wait();
      const launched = await post(app, first.url, first.payload);
      expect(launched.statusCode).toBe(201);
      const before = await runsOf(busy.id);

      expect(answer(await post(app, second.url, second.payload))).toEqual(refusal('run_in_progress'));
      await db.update(t.agents).set({ provider: 'openai' }).where(eq(t.agents.id, busy.id));
      // a missing key is named after a run in progress
      expect(answer(await post(app, second.url, second.payload))).toEqual(refusal('run_in_progress'));
      expect(await runsOf(busy.id)).toEqual(before);

      await db.update(t.agents).set({ provider: 'openrouter' }).where(eq(t.agents.id, busy.id));
      llm.release();
      await ended(launched.json().run_id);
    }
  });

  it('AC-34: "Run all agents" starts one, skips three with reasons and leaves out the disabled one', async () => {
    const { app, llm, ws } = await setup();
    const ready = await newAgent(ws);
    const empty = await newAgent(ws, { cases: 0 });
    const busy = await newAgent(ws);
    const keyless = await newAgent(ws, { provider: 'openai' });
    const disabled = await newAgent(ws, { enabled: false });
    llm.wait();
    const first = await post(app, `/agents/${busy.id}/eval-runs`, { trials: 1 });
    expect(first.statusCode).toBe(201);

    const res = await post(app, '/eval/runs', { trials: 3 });

    expect(res.statusCode).toBe(201);
    const ref = ({ id, name }: { id: string; name: string }) => ({ id, name });
    const { started, skipped } = res.json();
    expect(started).toEqual([{ agent: ref(ready), run_id: expect.any(String) }]);
    expect(skipped).toHaveLength(3);
    expect(skipped).toEqual(
      expect.arrayContaining([
        { agent: ref(empty), reason: 'no_cases' },
        { agent: ref(busy), reason: 'run_in_progress' },
        { agent: ref(keyless), reason: 'no_api_key' },
      ]),
    );
    expect(await runsOf(disabled.id)).toEqual([]);
    llm.release();
    expect(await ended(started[0].run_id)).toMatchObject({ status: 'done', trials: 3 });
    await ended(first.json().run_id);
  });

  it('AC-35: eval runs leave reviews, findings, agent_runs and Agent Performance as they were', async () => {
    const { app, ws } = await setup();
    const agent = await newAgent(ws);
    await newFinding(ws, agent.id);
    const day = 86_400_000;
    const query = new URLSearchParams({
      from: new Date(Date.now() - day).toISOString(),
      to: new Date(Date.now() + day).toISOString(),
    });
    const seen = async () => ({
      reviews: (await db.select().from(t.reviews)).length,
      findings: (await db.select().from(t.findings)).length,
      agentRuns: (await db.select().from(t.agentRuns)).length,
      performance: (await app.inject({ url: `/agents/performance?${query}` })).json(),
    });
    const before = await seen();
    // the view has something to change
    expect(before.performance).toMatchObject({ has_finished_runs: true });
    const [evalCase] = await db.select().from(t.evalCases).where(eq(t.evalCases.agentId, agent.id));

    const all = await post(app, '/eval/runs', { trials: 1 });
    await ended(all.json().started[0].run_id);
    const single = await post(app, `/eval-cases/${evalCase!.id}/run`);
    await ended(single.json().run_id);

    // both runs reported a finding of their own
    const trials = await db.select().from(t.evalRunResults);
    for (const runId of [all.json().started[0].run_id, single.json().run_id]) {
      expect(trials.find((r) => r.runId === runId)!.findings).toHaveLength(1);
    }
    expect(await seen()).toEqual(before);
  });

  it('AC-65: make-current restores four values as a new version and keeps versions and skills', async () => {
    const { app, ws } = await setup();
    const { id } = await new AgentsRepository(db).insert({
      workspaceId: ws,
      name: 'Versioned',
      provider: 'openrouter',
      model: 'old-model',
      systemPrompt: 'Old prompt',
      strategy: 'single-pass',
    });
    await newCase(ws, id);
    const skill = async (name: string, order: number) => {
      const [row] = await db
        .insert(t.skills)
        .values({ workspaceId: ws, name, description: 'd', type: 'custom', source: 'manual', body: name })
        .returning();
      await db.insert(t.agentSkills).values({ agentId: id, skillId: row!.id, order });
    };
    await skill('of-the-run', 0);
    const launched = await post(app, `/agents/${id}/eval-runs`, { trials: 1 });
    await ended(launched.json().run_id);
    // the skills change after the run, so a restore of its skills would show
    await db.delete(t.agentSkills).where(eq(t.agentSkills.agentId, id));
    await skill('added-later', 3);
    const changed = await app.inject({
      method: 'PUT',
      url: `/agents/${id}`,
      payload: { provider: 'openai', model: 'new-model', system_prompt: 'New prompt', strategy: 'map-reduce' },
    });
    expect(changed.json()).toMatchObject({ version: 2 });
    const versions = () =>
      db
        .select()
        .from(t.agentVersions)
        .where(eq(t.agentVersions.agentId, id))
        .orderBy(asc(t.agentVersions.version));
    const links = () => db.select().from(t.agentSkills).where(eq(t.agentSkills.agentId, id));
    const oldVersions = await versions();
    const oldLinks = await links();

    const res = await post(app, `/eval-runs/${launched.json().run_id}/make-current`);

    const four = {
      provider: 'openrouter',
      model: 'old-model',
      strategy: 'single-pass',
      system_prompt: 'Old prompt',
    };
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id, version: 3, ...four });
    const now = await versions();
    expect(now.map((v) => v.version)).toEqual([1, 2, 3]);
    expect(now.slice(0, 2)).toEqual(oldVersions);
    expect(now[2]!.configJson).toMatchObject(four);
    expect(await links()).toEqual(oldLinks);
  });

  it('AC-76: every route of the module answers 404 for another workspace and changes nothing', async () => {
    const { app, llm, ws: own } = await setup();
    const ownAgent = await newAgent(own, { cases: 0 });
    const other = await newWorkspace();
    const agent = await newAgent(other);
    const [evalCase] = await db.select().from(t.evalCases).where(eq(t.evalCases.agentId, agent.id));
    const { prId, findingId } = await newFinding(other, agent.id);
    // In progress, so that a cancel would change it. Launched by this app, as in one process.
    current = other;
    llm.wait();
    const launched = await post(app, `/agents/${agent.id}/eval-runs`, { trials: 1 });
    expect(launched.statusCode).toBe(201);
    const runId: string = launched.json().run_id;
    const rows = async () => ({
      cases: await db.select().from(t.evalCases).orderBy(t.evalCases.id),
      runs: await db.select().from(t.evalRuns).orderBy(t.evalRuns.id),
      agents: await db.select().from(t.agents).orderBy(t.agents.id),
    });
    const before = await rows();

    current = own;
    const requests = [
      { method: 'GET', url: `/findings/${findingId}/eval-draft` },
      { method: 'GET', url: `/pulls/${prId}/eval-cases` },
      { method: 'POST', url: `/agents/${agent.id}/eval-cases`, payload: CASE },
      {
        method: 'POST',
        url: `/agents/${ownAgent.id}/eval-cases`,
        payload: { ...CASE, finding_id: findingId },
      },
      { method: 'PUT', url: `/eval-cases/${evalCase!.id}`, payload: { ...CASE, name: 'Taken' } },
      { method: 'DELETE', url: `/eval-cases/${evalCase!.id}` },
      { method: 'POST', url: `/agents/${agent.id}/eval-runs`, payload: { trials: 1 } },
      { method: 'POST', url: `/eval-cases/${evalCase!.id}/run` },
      { method: 'POST', url: `/eval-runs/${runId}/cancel` },
      { method: 'POST', url: `/eval-runs/${runId}/make-current` },
    ] as const;
    const statuses: string[] = [];
    for (const request of requests) {
      const res = await app.inject(request);
      statuses.push(`${request.method} ${request.url} ${res.statusCode}`);
    }

    expect(statuses).toEqual(requests.map((r) => `${r.method} ${r.url} 404`));
    expect(await rows()).toEqual(before);
    llm.release();
    // the refused cancel did not stop the executor either
    expect(await ended(runId)).toMatchObject({ status: 'done' });
    // control: the same ids are found in their own workspace
    current = other;
    expect((await app.inject(requests[0])).statusCode).toBe(200);
    expect((await app.inject(requests[5])).statusCode).toBe(200);
  });

  it('AC-71: the eval tables have their new columns and indexes', async () => {
    const columns = await db.execute<{ name: string }>(sql`
      select table_name || '.' || column_name as name from information_schema.columns
      where table_name in ('eval_cases', 'eval_runs', 'eval_run_results')`);
    const names = columns.map((c) => c.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'eval_cases.agent_id',
        'eval_cases.finding_id',
        'eval_cases.created_at',
        ...['workspace_id', 'agent_id', 'kind', 'status', 'reason', 'error', 'finished_at', 'agent_version']
          .concat(['config', 'cases', 'dataset_version', 'dataset_key', 'trials', 'scoring_version', 'score'])
          .map((c) => `eval_runs.${c}`),
        ...['run_id', 'case_id', 'trial', 'status', 'content_key', 'findings', 'dropped', 'passed', 'error']
          .concat(['duration_ms', 'cost_usd', 'cost_estimated', 'cost_incomplete'])
          .map((c) => `eval_run_results.${c}`),
      ]),
    );
    for (const gone of ['eval_cases.owner_id', 'eval_cases.input_files', 'eval_runs.case_id', 'eval_runs.pass']) {
      expect(names).not.toContain(gone);
    }

    const indexes = await db.execute<{ name: string; def: string }>(sql`
      select indexname as name, indexdef as def from pg_indexes
      where tablename in ('eval_cases', 'eval_runs', 'eval_run_results')`);
    const def = new Map(indexes.map((i) => [i.name, i.def]));
    expect(def.get('eval_cases_agent_idx')).toContain('(agent_id)');
    expect(def.get('eval_cases_finding_uq')).toMatch(/UNIQUE .*\(finding_id\)/);
    expect(def.get('eval_run_results_case_idx')).toContain('(case_id)');
    expect(def.get('eval_run_results_run_id_case_id_trial_pk')).toMatch(/UNIQUE .*\(run_id, case_id, trial\)/);
    expect(def.get('eval_runs_ws_ran_at_idx')).toContain('(workspace_id, ran_at)');
    expect(def.get('eval_runs_agent_ran_at_idx')).toContain('(agent_id, ran_at)');
    expect(def.get('eval_runs_agent_running_uq')).toMatch(/UNIQUE .*\(agent_id\) WHERE \(status = 'running'/);
  });
});
