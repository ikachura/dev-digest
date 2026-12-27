import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import type { StructuredRequest, StructuredResult } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { Container } from '../src/platform/container.js';
import { ConfigError } from '../src/platform/errors.js';
import { MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';
import { AgentsRepository } from '../src/modules/agents/repository.js';
import { EvalRunsService } from '../src/modules/evals/runs.service.js';
import { EvalRunsRepository } from '../src/modules/evals/repository/runs.repo.js';
import * as t from '../src/db/schema.js';

/** SPEC-11 — launch and lifecycle of eval runs on a real database, with a model that waits. */

const d = (await dockerAvailable()) ? describe : describe.skip;

const DIFF = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -10,2 +10,3 @@
   port: 3000,
+  key: "x",
   url: y,`;
const REVIEW = { verdict: 'comment', summary: 'Read.', score: 100, findings: [] };
const TWENTY = Array.from({ length: 20 }, (_, i) => i);

/** Answers at once, or only after `release()` when it was made to wait. */
class GateLLM extends MockLLMProvider {
  requests: StructuredRequest<unknown>[] = [];
  release: () => void = () => undefined;
  private gate = Promise.resolve();

  constructor() {
    super('openai', { structured: REVIEW });
  }

  wait(): this {
    this.gate = new Promise((resolve) => (this.release = resolve));
    return this;
  }

  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.requests.push(req);
    await this.gate;
    return super.completeStructured(req);
  }
}

d('SPEC-11 lifecycle of eval runs (Testcontainers pg)', () => {
  let pg: PgFixture;
  let db: PgFixture['handle']['db'];
  let workspaceId: string;
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    db = pg.handle.db;
    const [ws] = await db.insert(t.workspaces).values({ name: 'default' }).returning();
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  async function newAgent(cases = 1) {
    const agent = await new AgentsRepository(db).insert({
      workspaceId,
      name: `Agent ${seq++}`,
      provider: 'openai',
      model: 'gpt-4.1',
      systemPrompt: 'You are a reviewer.',
    });
    for (let i = 0; i < cases; i++) await addCase(agent.id, `Case ${i}`);
    return agent;
  }

  async function addCase(agentId: string, name: string) {
    const [row] = await db
      .insert(t.evalCases)
      .values({
        workspaceId,
        agentId,
        name,
        inputDiff: DIFF,
        inputMeta: { title: name, description: null },
        expectedOutput: [],
      })
      .returning();
    return row!;
  }

  function serviceWith(llm: GateLLM) {
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    const container = new Container(config, db, {
      secrets: new MockSecretsProvider(),
      llm: { openai: llm },
    });
    return { container, service: new EvalRunsService(container) };
  }

  const runOf = async (id: string) =>
    (await db.select().from(t.evalRuns).where(eq(t.evalRuns.id, id)))[0];
  const runsOf = (agentId: string) =>
    db.select().from(t.evalRuns).where(eq(t.evalRuns.agentId, agentId)).orderBy(asc(t.evalRuns.ranAt));
  const trialsOf = (runId: string) =>
    db
      .select()
      .from(t.evalRunResults)
      .where(eq(t.evalRunResults.runId, runId))
      .orderBy(asc(t.evalRunResults.trial));
  const ended = (runId: string) =>
    vi.waitFor(
      async () => {
        const run = (await runOf(runId))!;
        // the test waits for the status, never for a time
        expect(run.status).not.toBe('running');
        return run;
      },
      { timeout: 10_000, interval: 10 },
    );

  it('saves the run, its snapshot and the waiting trials before the first model call (AC-20)', async () => {
    const agent = await newAgent(2);
    const llm = new GateLLM().wait();
    const { service } = serviceWith(llm);
    let atFirstCall: unknown[] | undefined;
    const call = llm.completeStructured.bind(llm);
    llm.completeStructured = async <T>(req: StructuredRequest<T>) => {
      atFirstCall ??= [await runsOf(agent.id), await db.select().from(t.evalRunResults)];
      return call(req);
    };
    const { runId } = await service.launch(workspaceId, agent.id, { trials: 3 });
    await vi.waitFor(() => expect(llm.requests.length).toBeGreaterThan(0));
    const [runs, trials] = atFirstCall as [
      (typeof t.evalRuns.$inferSelect)[],
      (typeof t.evalRunResults.$inferSelect)[],
    ];
    // everything that the run needs was there before anything was paid
    expect(runs).toEqual([
      expect.objectContaining({
        id: runId,
        kind: 'full',
        status: 'running',
        agentVersion: 1,
        datasetVersion: 1,
        trials: 3,
        scoringVersion: 1,
        config: {
          provider: 'openai',
          model: 'gpt-4.1',
          strategy: 'single-pass',
          system_prompt: 'You are a reviewer.',
          skills: [],
        },
      }),
    ]);
    // the content of both cases, in their order
    expect(runs[0]!.cases.map((c) => [c.name, c.input_diff])).toEqual([
      ['Case 0', DIFF],
      ['Case 1', DIFF],
    ]);
    // one row per trial
    expect(trials.map((r) => r.status)).toEqual(Array(6).fill('waiting'));
    llm.release();
    const run = await ended(runId);
    // all trials finished, and both empty cases passed
    expect(run).toMatchObject({ status: 'done', reason: null, score: { traces_passed: 2 } });
    // the end is after the start
    expect(run.finishedAt!.getTime()).toBeGreaterThanOrEqual(run.ranAt.getTime());
  });

  it('keeps to the snapshot when the case, the agent and a skill change (AC-21)', async () => {
    const agent = await newAgent(5);
    const [skill] = await db
      .insert(t.skills)
      .values({ workspaceId, name: 'Rule', description: '', type: 'custom', source: 'manual', body: 'Old text' })
      .returning();
    await db.insert(t.agentSkills).values({ agentId: agent.id, skillId: skill!.id, order: 0 });
    const llm = new GateLLM().wait();
    const { runId } = await serviceWith(llm).service.launch(workspaceId, agent.id, { trials: 1 });
    await vi.waitFor(() => expect(llm.requests).toHaveLength(4));
    await db.update(t.skills).set({ body: 'New text' }).where(eq(t.skills.id, skill!.id));
    await db.update(t.agents).set({ systemPrompt: 'New prompt' }).where(eq(t.agents.id, agent.id));
    await db.delete(t.evalCases).where(eq(t.evalCases.agentId, agent.id));
    llm.release();
    // the deleted cases are still scored
    expect(await ended(runId)).toMatchObject({ status: 'done', score: { traces_total: 5 } });
    const last = JSON.stringify(llm.requests[4]!.messages);
    // the fifth trial started after the changes
    expect(last).toContain('Old text');
    // the new texts are for the next run
    expect(last).not.toMatch(/New text|New prompt/);
  });

  it('starts one of two launches at the same moment, 20 times (AC-26)', async () => {
    const agent = await newAgent();
    const { service } = serviceWith(new GateLLM());
    // Without the index: a second service has a queue of its own, like another process.
    const other = serviceWith(new GateLLM()).service;
    for (const s of [service, other]) {
      await ended((await s.launch(workspaceId, agent.id, { trials: 1 })).runId);
    }
    for (const second of [service, other]) {
      for (const _ of TWENTY) {
        const before = (await runsOf(agent.id)).length;
        const gate = new GateLLM().wait();
        // Both wait in the model, so the first one is still running when the second is refused.
        const launch = (s: EvalRunsService) => {
          Reflect.get(s, 'container').llm = async () => gate;
          return s.launch(workspaceId, agent.id, { trials: 1 });
        };
        const results = await Promise.allSettled([launch(service), launch(second)]);
        const started = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value.runId] : []));
        const refused = results.flatMap((r) => (r.status === 'rejected' ? [r.reason] : []));
        // one run
        expect(started).toHaveLength(1);
        // and one clear refusal
        expect(refused).toEqual([
          expect.objectContaining({
            code: 'eval_run_refused',
            statusCode: 409,
            details: { reason: 'run_in_progress' },
          }),
        ]);
        // the refused launch left no row
        expect(await runsOf(agent.id)).toHaveLength(before + 1);
        gate.release();
        await ended(started[0]!);
      }
    }
  });

  it('reads nothing for a launch while an earlier one is not saved (AC-28)', async () => {
    const [first, second] = [await newAgent(), await newAgent()];
    const llm = new GateLLM();
    const { container, service } = serviceWith(llm);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const provider = vi.fn(async () => {
      await held;
      return llm;
    });
    container.llm = provider;
    const launches = [first, second].map((a) => service.launch(workspaceId, a.id, { trials: 1 }));
    await vi.waitFor(() => expect(provider).toHaveBeenCalledTimes(1));
    await db.update(t.agents).set({ model: 'changed-later' }).where(eq(t.agents.id, second.id));
    release();
    const [, { runId }] = await Promise.all(launches as [Promise<{ runId: string }>, Promise<{ runId: string }>]);
    // a snapshot taken before the change would still have the old model
    expect((await runOf(runId))!.config.model).toBe('changed-later');
    await Promise.all((await Promise.all(launches)).map((l) => ended(l.runId)));
  });

  it('gives the same number to the same contents (AC-28)', async () => {
    const agent = await newAgent();
    const { service } = serviceWith(new GateLLM());
    const [evalCase] = await db.select().from(t.evalCases).where(eq(t.evalCases.agentId, agent.id));
    const set = (values: Partial<typeof t.evalCases.$inferInsert>) =>
      db.update(t.evalCases).set(values).where(eq(t.evalCases.id, evalCase!.id));
    const version = async () =>
      (await ended((await service.launch(workspaceId, agent.id, { trials: 1 })).runId)).datasetVersion;
    const versions = [await version()];
    await set({ name: 'Renamed' });
    versions.push(await version());
    await set({ inputDiff: `${DIFF}\n+  more: 1,` });
    versions.push(await version());
    await set({ inputDiff: DIFF });
    versions.push(await version());
    // run, renamed, edited, edited back
    expect(versions).toEqual([1, 1, 2, 1]);
    const { runId } = await service.launchCase(workspaceId, evalCase!.id);
    // a case run is no version of the set
    expect(await ended(runId)).toMatchObject({ kind: 'case', trials: 1, datasetVersion: null, datasetKey: null });
  });

  it('calls the provider that it saved, also when the agent changes at that moment (AC-21)', async () => {
    const agent = await newAgent();
    const llm = new GateLLM();
    const { container, service } = serviceWith(llm);
    const asked: string[] = [];
    container.llm = async (id) => {
      asked.push(id);
      await db
        .update(t.agents)
        .set({ provider: 'anthropic', model: 'other', version: 2 })
        .where(eq(t.agents.id, agent.id));
      await db.update(t.evalCases).set({ name: 'Too late' }).where(eq(t.evalCases.agentId, agent.id));
      return llm;
    };
    const { runId } = await service.launch(workspaceId, agent.id, { trials: 1 });
    // the snapshot is of the moment before the change
    expect(await ended(runId)).toMatchObject({
      status: 'done',
      agentVersion: 1,
      config: { provider: 'openai', model: 'gpt-4.1' },
      // read after the change, but of the same moment as the agent
      cases: [{ name: 'Case 0' }],
    });
    // asked once, for the saved provider, and called with the saved model
    expect([asked, llm.requests.map((r) => r.model)]).toEqual([['openai'], ['gpt-4.1']]);
  });

  it('refuses without cases or without a key and saves no run (AC-26)', async () => {
    const { container, service } = serviceWith(new GateLLM());
    container.llm = async () => {
      throw new ConfigError('OPENAI_API_KEY is not configured');
    };
    for (const [cases, reason] of [
      [0, 'no_cases'],
      [1, 'no_api_key'],
    ] as const) {
      const agent = await newAgent(cases);
      // the page shows this reason
      await expect(service.launch(workspaceId, agent.id, { trials: 1 })).rejects.toMatchObject({
        details: { reason },
      });
      // no row that looks like a failed run
      expect(await runsOf(agent.id)).toEqual([]);
    }
  });

  it('cancel keeps the finished trials and adds nothing later (AC-32)', async () => {
    const agent = await newAgent(6);
    const llm = new GateLLM();
    const { service } = serviceWith(llm);
    // The first round answers, the rest waits.
    const call = llm.completeStructured.bind(llm);
    let n = 0;
    llm.completeStructured = async <T>(req: StructuredRequest<T>) => {
      if (++n === 3) llm.wait();
      return call(req);
    };
    const { runId } = await service.launch(workspaceId, agent.id, { trials: 1 });
    const done = async () => (await trialsOf(runId)).filter((r) => r.status === 'done').length;
    // calls 1 and 2 were answered, and 4 others wait
    await vi.waitFor(async () => expect([await done(), llm.requests.length]).toEqual([2, 6]));
    await service.cancel(workspaceId, runId);
    // at once, not when the model answers
    expect(await runOf(runId)).toMatchObject({ status: 'cancelled', reason: 'cancelled', score: null });
    llm.release();
    await vi.waitFor(() => expect(Reflect.get(service, 'executor').active.size).toBe(0));
    // the four late answers are not saved
    expect(await done()).toBe(2);
    await service.cancel(workspaceId, runId);
    // a second click changes nothing
    expect((await runOf(runId))!.status).toBe('cancelled');
  });

  it('cancel by an id in upper case frees a hanging call too (AC-32)', async () => {
    const agent = await newAgent();
    const llm = new GateLLM().wait();
    const { service } = serviceWith(llm);
    const { runId } = await service.launch(workspaceId, agent.id, { trials: 1 });
    await vi.waitFor(() => expect(llm.requests).toHaveLength(1));
    await service.cancel(workspaceId, runId.toUpperCase());
    // the model has not answered, and the executor is done with the run
    await vi.waitFor(() => expect(Reflect.get(service, 'executor').active.size).toBe(0));
    llm.release();
    // the end that the user chose
    expect((await runOf(runId))!.status).toBe('cancelled');
  });

  it('saves nothing for a run that has ended without its executor (AC-32)', async () => {
    const agent = await newAgent();
    const llm = new GateLLM().wait();
    const { runId } = await serviceWith(llm).service.launch(workspaceId, agent.id, { trials: 1 });
    await serviceWith(new GateLLM()).service.cancel(workspaceId, runId);
    const [before, trials] = [await runOf(runId), await trialsOf(runId)];
    const repo = new EvalRunsRepository(db);
    const saved = await repo.saveTrial(runId, {
      caseId: trials[0]!.caseId,
      trial: 1,
      status: 'done',
      findings: [],
      dropped: [],
      passed: true,
      error: null,
      durationMs: 1,
      costUsd: 1,
      costEstimated: false,
      costIncomplete: false,
    });
    // the executor stops when it hears this
    expect(saved).toBe(false);
    await repo.endRun(runId, { status: 'done', reason: null, error: null, score: null });
    // a run ends once
    expect([await runOf(runId), await trialsOf(runId)]).toEqual([before, trials]);
    llm.release();
  });

  it('ends stale runs, also with the first launch when it failed at the start (AC-31)', async () => {
    const agent = await newAgent();
    const stale = async () => {
      const [run] = await db
        .insert(t.evalRuns)
        .values({
          workspaceId,
          agentId: agent.id,
          kind: 'full',
          status: 'running',
          agentVersion: 1,
          config: { provider: 'openai', model: 'm', strategy: 'auto', system_prompt: '', skills: [] },
          cases: [],
          datasetVersion: 1,
          datasetKey: 'key',
          trials: 1,
          scoringVersion: 1,
        })
        .returning();
      await db.insert(t.evalRunResults).values({
        runId: run!.id,
        caseId: agent.id,
        trial: 1,
        status: 'done',
        contentKey: 'k',
      });
      return run!.id;
    };
    const first = await stale();
    const { service } = serviceWith(new GateLLM());
    // what server.ts does before it listens
    expect(await service.reapStaleRuns()).toBe(1);
    // the page says why
    expect(await runOf(first)).toMatchObject({ status: 'failed', reason: 'server_restarted', score: null });
    // the finished trial stays in the details
    expect((await trialsOf(first))[0]!.status).toBe('done');

    const second = await stale();
    const reap = vi
      .spyOn(EvalRunsRepository.prototype, 'failAllRunning')
      .mockRejectedValueOnce(new Error('no connection'));
    const launch = () => service.launch(workspaceId, agent.id, { trials: 1 });
    // a run could belong to a dead process, so nothing is launched yet
    await expect(launch()).rejects.toThrow('no connection');
    const { runId } = await launch();
    // the next launch tried again and was not blocked by the stale run
    expect((await runOf(second))!.reason).toBe('server_restarted');
    await ended(runId);
    await ended((await launch()).runId);
    // start, failed launch, next launch, and never again
    expect(reap).toHaveBeenCalledTimes(2);
    reap.mockRestore();
  });

  it('deleting the agent deletes its run and stops it (AC-77)', async () => {
    const agent = await newAgent(6);
    const llm = new GateLLM().wait();
    const { service } = serviceWith(llm);
    const { runId } = await service.launch(workspaceId, agent.id, { trials: 1 });
    await vi.waitFor(() => expect(llm.requests).toHaveLength(4));
    await new AgentsRepository(db).deleteById(workspaceId, agent.id);
    llm.release();
    await vi.waitFor(() => expect(Reflect.get(service, 'executor').active.size).toBe(0));
    // two trials were left and did not start
    expect(llm.requests).toHaveLength(4);
    // nothing of it is left
    expect([await runOf(runId), await trialsOf(runId)]).toEqual([undefined, []]);
  });

  describe('over HTTP', () => {
    const appWith = (env: Record<string, string>) =>
      buildApp({
        config: loadConfig({ ...process.env, ...env } as NodeJS.ProcessEnv),
        db,
        overrides: {
          secrets: new MockSecretsProvider(),
          auth: {
            currentUser: async () => ({ id: 'u', email: 'you@local', name: 'You' }),
            currentWorkspace: async () => ({ id: workspaceId, name: 'default' }),
          },
          llm: { openai: new GateLLM() },
        },
      });

    it('makes a case from a finding, runs it and makes its prompt current again', async () => {
      const app = await appWith({ NODE_ENV: 'test' });
      const agent = await newAgent(0);
      const [repo] = await db
        .insert(t.repos)
        .values({ workspaceId, owner: 'acme', name: 'evals', fullName: 'acme/evals' })
        .returning();
      const [pull] = await db
        .insert(t.pullRequests)
        .values({
          workspaceId,
          repoId: repo!.id,
          number: 1,
          title: 'Add a key',
          author: 'dev',
          branch: 'b',
          base: 'main',
          headSha: 'sha',
        })
        .returning();
      await db.insert(t.prFiles).values({
        prId: pull!.id,
        path: 'src/a.ts',
        patch: DIFF.slice(DIFF.indexOf('@@')),
      });
      const [review] = await db
        .insert(t.reviews)
        .values({ workspaceId, prId: pull!.id, agentId: agent.id, kind: 'review' })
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
        })
        .returning();
      const draftUrl = `/findings/${finding!.id}/eval-draft`;
      const undecided = await app.inject({ url: draftUrl });
      // nobody has said yet whether the finding is right
      expect([undecided.statusCode, undecided.json().error.code]).toEqual([409, 'finding_undecided']);
      await db.update(t.findings).set({ acceptedAt: new Date() }).where(eq(t.findings.id, finding!.id));
      const draft = (await app.inject({ url: draftUrl })).json();
      // the stored patch with its headers, and the agent of the review
      expect(draft).toMatchObject({ agent_id: agent.id, input_diff: DIFF, case_id: null });

      const url = `/agents/${agent.id}/eval-cases`;
      const save = () => app.inject({ method: 'POST', url, payload: draft });
      const answers = await Promise.all([save(), save()]);
      // two tabs save the same finding: one case
      expect(answers.map((a) => a.statusCode).sort()).toEqual([201, 409]);
      const created = answers.find((a) => a.statusCode === 201)!.json();
      // the other tab can open the case that exists
      expect(answers.find((a) => a.statusCode === 409)!.json().error).toMatchObject({
        code: 'finding_has_case',
        details: { case_id: created.id },
      });
      const ofPull = await app.inject({ url: `/pulls/${pull!.id}/eval-cases` });
      // the button becomes "In eval set"
      expect(ofPull.json()).toEqual([{ finding_id: finding!.id, case_id: created.id }]);

      const caseUrl = `/eval-cases/${created.id}`;
      const invalid = await app.inject({ method: 'PUT', url: caseUrl, payload: { ...draft, name: ' ' } });
      // the form shows the same codes as before the request
      expect([invalid.statusCode, invalid.json().error.details]).toEqual([
        422,
        { problems: [{ code: 'name_empty' }] },
      ]);
      const renamed = await app.inject({
        method: 'PUT',
        url: caseUrl,
        payload: { ...draft, name: 'Key', finding_id: null },
      });
      // the link to the finding is not a part of an edit
      expect(renamed.json()).toEqual({ ...created, name: 'Key' });

      const run = await app.inject({ method: 'POST', url: `${caseUrl}/run` });
      // the form reads this run until it ends
      expect([run.statusCode, run.json()]).toEqual([201, { run_id: expect.any(String) }]);
      // the finding was not reported again
      expect(await ended(run.json().run_id)).toMatchObject({ status: 'done', score: { recall: 0 } });

      await app.inject({ method: 'PUT', url: `/agents/${agent.id}`, payload: { system_prompt: 'Worse' } });
      const restored = await app.inject({
        method: 'POST',
        url: `/eval-runs/${run.json().run_id}/make-current`,
      });
      // a new version with the old prompt
      expect(restored.json()).toMatchObject({ version: 3, system_prompt: 'You are a reviewer.' });

      const all = await app.inject({ method: 'POST', url: '/eval/runs', payload: { trials: 1 } });
      const { started, skipped } = all.json();
      // this agent has a case
      expect(started).toContainEqual({
        agent: { id: agent.id, name: agent.name },
        run_id: expect.any(String),
      });
      // the agent of an earlier test without cases is named
      expect(skipped).toContainEqual({ agent: expect.any(Object), reason: 'no_cases' });
      await Promise.all(started.map((s: { run_id: string }) => ended(s.run_id)));
      const removed = await app.inject({ method: 'DELETE', url: caseUrl });
      // the answer is the deleted case
      expect([removed.statusCode, removed.json().id]).toEqual([200, created.id]);
      await app.close();
    });

    it('allows 10 launches per minute over all three routes together', async () => {
      const app = await appWith({ NODE_ENV: 'production', LOG_LEVEL: 'silent' });
      const agent = await newAgent(0);
      const routes = [
        { url: `/agents/${agent.id}/eval-runs`, payload: { trials: 1 } },
        { url: `/eval-cases/${agent.id}/run`, payload: {} },
        // refused by its body, so that no agent is run
        { url: '/eval/runs', payload: { trials: 2 } },
      ];
      const statuses: number[] = [];
      for (let i = 0; i < 12; i++) {
        const res = await app.inject({ method: 'POST', ...routes[i % 3]! });
        statuses.push(res.statusCode);
      }
      await app.close();
      // a limit per route would let 30 through
      expect(statuses).toEqual([409, 404, 422, 409, 404, 422, 409, 404, 422, 409, 429, 429]);
    });
  });
});
