import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  RunTrace,
  type CiResultArtifact,
  type CiRunsView,
  type RepoRef,
  type RunArtifact,
  type WorkflowRun,
} from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { MockAuthProvider, MockGitHubClient, MockSecretsProvider } from '../src/adapters/mocks.js';
import ciRoutes from '../src/modules/ci/routes.js';
import { CiRepository, type RunRecord } from '../src/modules/ci/repository.js';
import { MAX_RESULT_BYTES, WORKFLOW_PATH } from '../src/modules/ci/constants.js';
import { buildTrace } from '../src/modules/ci/result.domain.js';
import { buildZip } from '../src/modules/ci/zip.domain.js';
import * as t from '../src/db/schema.js';

/** SPEC-09: reading the results of CI runs, with GitHub mocked. */

const d = (await dockerAvailable()) ? describe : describe.skip;
const config = () =>
  loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv);

const SHA = 'a'.repeat(40);
const RESULT_FILE = 'devdigest-result.json';
const MARK = 'RESULT-MARKER';

/** What GitHub has in one repository. Artifacts and zips by run id. */
interface World {
  id: number;
  runs: WorkflowRun[];
  artifacts: Map<number, RunArtifact[]>;
  zips: Map<number, Uint8Array | Error>;
}

d('CI runs (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let foreignApp: FastifyInstance;
  let ws: string;
  let github: MockGitHubClient;
  let worlds: Record<string, World>;
  let agent: string;
  let second: string;

  const db = () => pg.handle.db;
  const world = (repo = 'acme/api') => worlds[repo]!;
  const of = (ref: RepoRef) => {
    const found = worlds[`${ref.owner}/${ref.name}`];
    if (!found) throw Object.assign(new Error('Not Found'), { status: 404 });
    return found;
  };
  const calls = (method: string) => github.calls.filter((c) => c.method === method).length;

  async function view(query = 'refresh=true', on = app): Promise<CiRunsView> {
    const res = await on.inject({ method: 'GET', url: `/ci-runs?${query}` });
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  }
  const statuses = (v: CiRunsView) => v.runs.map((r) => [r.status, r.reason]);

  async function addAgent(name: string): Promise<string> {
    const [row] = await db()
      .insert(t.agents)
      .values({ workspaceId: ws, name, provider: 'openrouter', model: 'm', systemPrompt: 'P' })
      .returning();
    return row!.id;
  }
  let exports = 0;
  /** Like an export: through the repository class, so the reset of D8 is included. */
  async function installed(agentId: string, repo = 'acme/api', githubRepoId = world(repo).id) {
    await new CiRepository(db()).saveInstallation(ws, {
      agentId,
      repo,
      githubRepoId,
      agentVersion: 3,
      triggers: ['opened'],
      postAs: 'none',
      fingerprint: `f${(exports += 1)}`,
      prUrl: 'https://github.com/acme/api/pull/1',
    });
  }

  function addRun(id: number, over: Partial<WorkflowRun> = {}, repo = 'acme/api'): WorkflowRun {
    const run: WorkflowRun = {
      id,
      attempt: 1,
      status: 'completed',
      conclusion: 'success',
      event: 'pull_request',
      path: WORKFLOW_PATH,
      head_sha: SHA,
      head_branch: 'feat/x',
      repository_id: world(repo).id,
      head_repository_id: world(repo).id,
      pr_number: 7,
      started_at: new Date(Date.UTC(2026, 11, 20, 10, id % 60)).toISOString(),
      ...over,
    };
    world(repo).runs.unshift(run);
    return run;
  }
  const resultOf = (run: WorkflowRun, over: Partial<CiResultArtifact> = {}): CiResultArtifact => ({
    repository_id: run.repository_id,
    pr_number: 7,
    commit_sha: SHA,
    run_id: run.id,
    run_attempt: run.attempt,
    agent_id: agent,
    agent: MARK,
    agent_version: 3,
    provider: 'openrouter',
    model: MARK,
    runner_version: MARK,
    node_version: 'v22',
    verdict: 'request_changes',
    findings_count: 2,
    critical: 1,
    warning: 1,
    suggestion: 0,
    blockers: 1,
    grounding: '2/2 passed',
    tokens_in: 100,
    tokens_out: 20,
    cost_usd: 0.5,
    cost_estimated: true,
    duration_ms: 4000,
    ...over,
  });
  function upload(run: WorkflowRun, zip: Uint8Array | Error, over: Partial<RunArtifact> = {}, repo = 'acme/api') {
    const id = run.id * 10 + run.attempt;
    const artifact = { id, name: `devdigest-result-${run.attempt}`, size: 500, expired: false, ...over };
    const w = world(repo);
    w.artifacts.set(run.id, [...(w.artifacts.get(run.id) ?? []), artifact]);
    w.zips.set(id, zip);
  }
  const zipOf = (value: unknown, path = RESULT_FILE) => buildZip([{ path, contents: JSON.stringify(value) }]);
  const uploadResult = (run: WorkflowRun, over: Partial<CiResultArtifact> = {}, repo = 'acme/api') =>
    upload(run, zipOf(resultOf(run, over)), {}, repo);

  const agentRuns = () => db().select().from(t.agentRuns).where(eq(t.agentRuns.workspaceId, ws));
  const rows = () => db().select().from(t.ciRuns).where(eq(t.ciRuns.workspaceId, ws));
  const installations = () => db().select().from(t.ciInstallations);
  /** Everything that a CI run can change. */
  const snapshot = async () => ({
    runs: await rows(),
    agentRuns: await agentRuns(),
    traces: await db().select().from(t.runTraces),
    installations: await installations(),
  });

  beforeAll(async () => {
    pg = await startPg();
    const [own, other] = await db()
      .insert(t.workspaces)
      .values([{ name: 'own' }, { name: 'other' }])
      .returning();
    ws = own!.id;
    const proxy = new Proxy({} as MockGitHubClient, {
      get: (_target, key) => {
        const value = Reflect.get(github, key) as unknown;
        return typeof value === 'function' ? value.bind(github) : value;
      },
    });
    const start = async (workspace: string) => {
      const built = await buildApp({
        config: config(),
        db: db(),
        overrides: {
          secrets: new MockSecretsProvider(),
          github: proxy,
          auth: new MockAuthProvider(undefined, { id: workspace, name: 'w' }),
        },
      });
      if (!built.hasRoute({ method: 'GET', url: '/ci-runs' })) await built.register(ciRoutes);
      return built;
    };
    app = await start(ws);
    foreignApp = await start(other!.id);
  });
  afterAll(async () => {
    await app?.close();
    await foreignApp?.close();
    await pg?.stop();
  });

  beforeEach(async () => {
    await db().delete(t.ciRuns);
    await db().delete(t.agentRuns);
    await db().delete(t.agents);
    const empty = (id: number): World => ({ id, runs: [], artifacts: new Map(), zips: new Map() });
    worlds = { 'acme/api': empty(5), 'acme/web': empty(6) };
    github = new MockGitHubClient({
      repository: (ref) => ({ id: of(ref).id, default_branch: 'main' }),
      workflowRuns: (ref) => of(ref).runs,
      runArtifacts: (ref, id) => of(ref).artifacts.get(id) ?? [],
      artifactZip: (ref, id) => of(ref).zips.get(id)!,
      pullRefs: (ref, n) => (n === 7 ? { base_repo_id: of(ref).id, head_ref: 'feat/x' } : null),
    });
    agent = await addAgent('Security');
    second = await addAgent('Style');
    await installed(agent);
  });

  it('no installations → no rows and no GitHub call', async () => {
    await db().delete(t.ciInstallations);
    expect(await view()).toEqual({
      runs: [],
      has_more: false,
      installations_total: 0,
      installations: null,
      read_failures: [],
    });
    expect(github.calls).toEqual([]);
  });

  it('AC-32: asks for the runs of our workflow, at most 50 of the last 30 days', async () => {
    await view();
    const [, opts] = github.calls.find((c) => c.method === 'listWorkflowRuns')!.args as [
      RepoRef,
      { workflow: string; createdAfter: Date; limit: number },
    ];
    expect(opts).toMatchObject({ workflow: 'devdigest-review.yml', limit: 50 });
    expect((Date.now() - opts.createdAfter.getTime()) / 86_400_000).toBeCloseTo(30, 1);
  });

  it('AC-37, AC-38: an accepted result is a row, an agent run without a PR, and a trace', async () => {
    uploadResult(addRun(1, { conclusion: 'failure' }));
    const res = await view();
    expect(res.runs).toEqual([
      {
        id: expect.any(String),
        repo: 'acme/api',
        pr_number: 7,
        agent_id: agent,
        agent: 'Security',
        ran_at: '2026-12-20T10:01:00.000Z',
        status: 'succeeded',
        reason: null,
        verdict: 'request_changes',
        findings_count: 2,
        cost_usd: 0.5,
        cost_estimated: true,
        duration_ms: 4000,
        run_url: 'https://github.com/acme/api/actions/runs/1',
      },
    ]);
    const [run, ...others] = await agentRuns();
    expect(others).toEqual([]);
    expect(run).toMatchObject({
      agentId: agent,
      prId: null,
      source: 'ci',
      status: 'done',
      findingsCount: 2,
      blockers: 1,
      tokensIn: 100,
      costUsd: 0.5,
      costEstimated: true,
      score: null,
    });
    const trace = await app.inject({ method: 'GET', url: `/runs/${run!.id}/trace` });
    expect(RunTrace.parse(trace.json()).config).toMatchObject({ source: 'ci', pr: 7 });
    expect(trace.body).toContain('https://github.com/acme/api/actions/runs/1');
    expect((await installations())[0]).toMatchObject({ lastAcceptedVersion: 3 });
  });

  describe('AC-33, AC-34: a failed check → Rejected with its reason, no value saved', () => {
    const cases: [reason: string, name: string, make: () => void][] = [
      ['invalid', 'an extra key', () => { const r = addRun(1); upload(r, zipOf({ ...resultOf(r), extra: 1 })); }],
      ['repository', 'another repository id', () => uploadResult(addRun(1), { repository_id: 99 })],
      ['commit', 'another commit', () => uploadResult(addRun(1), { commit_sha: 'b'.repeat(40) })],
      ['run', 'another run', () => uploadResult(addRun(1), { run_id: 2 })],
      ['workflow', 'a fork', () => uploadResult(addRun(1, { head_repository_id: 99 }))],
      ['pull_request', 'a PR of nobody', () => uploadResult(addRun(1), { pr_number: 8 })],
      ['agent', 'an agent that is not installed', () => uploadResult(addRun(1), { agent_id: second })],
      ['invalid', 'a body above the limit', () => upload(addRun(1), new Uint8Array(MAX_RESULT_BYTES + 1))],
      ['invalid', 'two entries', () => {
        const file = { path: RESULT_FILE, contents: JSON.stringify(resultOf(addRun(1))) };
        upload(world().runs[0]!, buildZip([file, { path: 'x', contents: MARK }]));
      }],
      ['invalid', 'another name', () => { const r = addRun(1); upload(r, zipOf(resultOf(r), 'other.json')); }],
      ['invalid', 'another path', () => { const r = addRun(1); upload(r, zipOf(resultOf(r), `a/${RESULT_FILE}`)); }],
      ['invalid', 'a broken archive', () => { const r = addRun(1); upload(r, zipOf(resultOf(r)).subarray(5)); }],
      ['invalid', 'an entry that expands above the limit', () =>
        upload(addRun(1), buildZip([{ path: RESULT_FILE, contents: ' '.repeat(MAX_RESULT_BYTES + 1) }]))],
      ['invalid', 'not JSON', () => upload(addRun(1), buildZip([{ path: RESULT_FILE, contents: '{' }]))],
    ];
    it.each(cases)('%s: %s', async (reason, _name, make) => {
      make();
      const res = await view();
      expect(res.runs).toEqual([
        expect.objectContaining({
          status: 'rejected',
          reason,
          agent_id: agent, // the only installation of the repository
          verdict: null,
          findings_count: null,
          cost_usd: null,
          duration_ms: null,
        }),
      ]);
      const after = await snapshot();
      expect(JSON.stringify(after)).not.toContain(MARK);
      expect([after.agentRuns, after.traces]).toEqual([[], []]);
      expect(after.installations[0]!.lastAcceptedVersion).toBeNull();
      await view();
      expect(calls('listRunArtifacts')).toBe(1); // a finished attempt is not read again
    });

    it('invalid: a size above the limit → no download at all', async () => {
      const run = addRun(1);
      upload(run, zipOf(resultOf(run)), { size: MAX_RESULT_BYTES + 1 });
      expect(statuses(await view())).toEqual([['rejected', 'invalid']]);
      expect(calls('downloadArtifact')).toBe(0);
    });
  });

  it('AC-36: status of runs without a result; a cancelled or quietly passed run is not listed', async () => {
    addRun(1, { status: 'in_progress', conclusion: null, started_at: new Date().toISOString() });
    addRun(2, { conclusion: 'failure' });
    const expired = addRun(3, { conclusion: 'failure' });
    upload(expired, new Uint8Array(), { expired: true });
    addRun(4, { conclusion: 'cancelled' });
    addRun(5);
    uploadResult(addRun(6), { findings_count: 0, critical: 0, warning: 0, verdict: 'approve' });
    const res = await view();
    expect(statuses(res)).toEqual([
      ['running', null],
      ['no_findings', null],
      ['failed', 'expired'],
      ['failed', null],
    ]);
    expect(await rows()).toHaveLength(6);

    github.calls = [];
    await view();
    expect(calls('listRunArtifacts')).toBe(0); // only the running one is looked at, and it still runs
  });

  it('a run that is "running" for more than a day is not listed and is no last run', async () => {
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
    addRun(1, { conclusion: 'failure', started_at: hoursAgo(40) });
    addRun(2, { conclusion: 'failure', started_at: hoursAgo(30) });
    addRun(3, { status: 'in_progress', conclusion: null, started_at: hoursAgo(25) });
    await view();
    const tab = await view(`agent_id=${agent}&limit=2`);
    expect(tab.runs.map((r) => r.run_url.at(-1))).toEqual(['2', '1']);
    expect(tab.has_more).toBe(false);
    expect(tab.installations![0]!.last_run).toMatchObject({ status: 'failed', ran_at: world().runs.find((r) => r.id === 2)!.started_at });

    addRun(4, { status: 'in_progress', conclusion: null, started_at: hoursAgo(23) });
    const later = await view(`agent_id=${agent}&refresh=true`);
    expect(later.runs[0]!.status).toBe('running');
    expect(later.installations![0]!.last_run!.status).toBe('running');
  });

  it('AC-32, AC-35: parallel reads → one read of GitHub and one row; 60 s of memory; refresh asks again', async () => {
    uploadResult(addRun(1));
    const both = await Promise.all([view(), view(`agent_id=${agent}&refresh=true`), view()]);
    for (const res of both) expect(res.runs).toHaveLength(1);
    expect(calls('listWorkflowRuns')).toBe(1);
    expect([(await rows()).length, (await agentRuns()).length]).toEqual([1, 1]);

    github.calls = [];
    await view('');
    expect(github.calls).toEqual([]);
    await view('refresh=true');
    expect(calls('listWorkflowRuns')).toBe(1);
    expect([(await rows()).length, (await agentRuns()).length]).toEqual([1, 1]);
  });

  it('AC-35: a failed re-run clears the row and keeps the last accepted result; the next one updates it', async () => {
    uploadResult(addRun(1));
    await view();
    const [accepted] = await agentRuns();

    // GitHub still lists the artifact of attempt 1.
    Object.assign(world().runs[0]!, { attempt: 2, conclusion: 'failure', started_at: '2026-12-21T10:00:00Z' });
    expect((await view()).runs).toEqual([
      expect.objectContaining({ status: 'failed', reason: null, verdict: null, findings_count: null, cost_usd: null }),
    ]);
    expect(await agentRuns()).toEqual([accepted]);
    expect((await installations())[0]).toMatchObject({
      lastAcceptedVersion: 3,
      lastAcceptedRunAt: new Date('2026-12-20T10:01:00Z'),
    });

    const third = Object.assign(world().runs[0]!, { attempt: 3, started_at: '2026-12-22T10:00:00Z' });
    uploadResult(third, { agent_version: 4, findings_count: 9 });
    expect((await view()).runs).toEqual([expect.objectContaining({ status: 'succeeded', findings_count: 9 })]);
    expect(await agentRuns()).toEqual([expect.objectContaining({ id: accepted!.id, findingsCount: 9 })]);
    expect((await installations())[0]).toMatchObject({ lastAcceptedVersion: 4 });
  });

  it('a failed re-run that names no PR keeps the known number; a new number replaces it', async () => {
    addRun(1, { conclusion: 'failure' });
    expect((await view()).runs[0]!.pr_number).toBe(7);
    Object.assign(world().runs[0]!, { attempt: 2, pr_number: null });
    expect((await view()).runs[0]!.pr_number).toBe(7);
    Object.assign(world().runs[0]!, { attempt: 3, pr_number: 8 });
    expect((await view()).runs[0]!.pr_number).toBe(8);
  });

  describe('D28: writers in reverse order, without SingleFlight', () => {
    const record = async (run: WorkflowRun, over?: Partial<CiResultArtifact>): Promise<RunRecord> => {
      const repo = new CiRepository(db());
      const result = over && resultOf(run, over);
      return {
        repo: 'acme/api',
        run,
        state: { status: result ? 'succeeded' : 'running', reason: null },
        installation: (await repo.listInstallations(ws))[0]!,
        accepted: result ? { result, trace: buildTrace(result, 'https://github.com/x') } : null,
      };
    };

    it('a late running, a late older attempt and a second result of the attempt change nothing', async () => {
      const repo = new CiRepository(db());
      const run = addRun(1, { attempt: 2 });
      expect(await repo.saveRun(ws, await record(run, {}))).toBe(true);
      const before = await snapshot();
      expect(await repo.saveRun(ws, await record(run))).toBe(false);
      expect(await repo.saveRun(ws, await record({ ...run, attempt: 1 }, { findings_count: 50 }))).toBe(false);
      expect(await repo.saveRun(ws, await record(run, { findings_count: 50 }))).toBe(false);
      expect(await snapshot()).toEqual(before);
    });

    it('many writers at once → one row and one agent run', async () => {
      const repo = new CiRepository(db());
      const run = addRun(1);
      const records = await Promise.all([record(run), record(run, {}), record(run, {}), record(run), record(run, {})]);
      await Promise.all(records.map((r) => repo.saveRun(ws, r)));
      expect(await rows()).toEqual([expect.objectContaining({ status: 'succeeded', findingsCount: 2 })]);
      expect(await agentRuns()).toHaveLength(1);
    });

    it('an older run accepted later does not move the last accepted version back', async () => {
      const repo = new CiRepository(db());
      await repo.saveRun(ws, await record(addRun(5), { agent_version: 8 }));
      await repo.saveRun(ws, await record(addRun(4), { agent_version: 7 }));
      expect((await installations())[0]).toMatchObject({ lastAcceptedVersion: 8 });
      expect(await agentRuns()).toHaveLength(2);
    });
  });

  it('AC-39, AC-40: waiting → last run → replaced by the agent exported later', async () => {
    const own = async (id: string) => (await view(`agent_id=${id}&refresh=true`)).installations![0]!;
    expect(await own(agent)).toMatchObject({
      active: false,
      last_run: null,
      replaced_by: null,
      last_accepted_version: null,
      pr_url: 'https://github.com/acme/api/pull/1',
      update_available: true,
    });
    uploadResult(addRun(1));
    expect(await own(agent)).toMatchObject({
      active: true,
      last_accepted_version: 3,
      last_run: { status: 'succeeded', ran_at: '2026-12-20T10:01:00.000Z', run_url: 'https://github.com/acme/api/actions/runs/1' },
    });

    await installed(second);
    addRun(2, { conclusion: 'failure' }); // whose run it is cannot be known now
    expect(await own(second)).toMatchObject({ active: false, last_run: null, replaced_by: null });
    expect(await own(agent)).toMatchObject({ active: true, replaced_by: null });
    expect((await view()).runs[0]).toMatchObject({ status: 'failed', agent_id: null, agent: null });

    uploadResult(addRun(3), { agent_id: second });
    expect(await own(second)).toMatchObject({ active: true, replaced_by: null });
    expect(await own(agent)).toMatchObject({ active: false, replaced_by: 'Style' });
    const tab = await view(`agent_id=${agent}`);
    expect(tab.runs.map((r) => r.agent_id)).toEqual([agent]);
    expect(tab.installations_total).toBe(1);
    expect((await view()).installations_total).toBe(2);
  });

  it('U3.10: a repository created again under the same name', async () => {
    await installed(second);
    uploadResult(addRun(1));
    uploadResult(addRun(2), { agent_id: second });
    expect(statuses(await view())).toEqual([['succeeded', null], ['succeeded', null]]);

    worlds['acme/api'] = { id: 55, runs: [], artifacts: new Map(), zips: new Map() };
    uploadResult(addRun(3));
    expect((await view()).runs[0]).toMatchObject({ status: 'rejected', reason: 'repository', agent_id: null });

    await installed(agent); // the export finds the new id
    const own = async (id: string) => (await view(`agent_id=${id}&refresh=true`)).installations![0]!;
    expect(await own(agent)).toMatchObject({ active: false, last_run: null, replaced_by: null, last_accepted_version: null });
    expect(await own(second)).toMatchObject({ active: false, replaced_by: null, last_accepted_version: null });

    uploadResult(addRun(4));
    expect(await own(agent)).toMatchObject({ active: true, last_accepted_version: 3 });
  });

  it('AC-46: a failing repository is named, the other one is updated, saved runs stay', async () => {
    await installed(agent, 'acme/web');
    uploadResult(addRun(1));
    await view();
    delete worlds['acme/api'];
    uploadResult(addRun(2, {}, 'acme/web'), {}, 'acme/web');
    const res = await view();
    expect(res.runs.map((r) => r.repo)).toEqual(['acme/web', 'acme/api']);
    expect(res.read_failures).toEqual([{ repo: 'acme/api', message: 'GitHub answered 404: Not Found' }]);
    // The error is remembered together with the read.
    github.calls = [];
    expect((await view('')).read_failures).toHaveLength(1);
    expect(github.calls).toEqual([]);
  });

  it('an error in one run leaves it for the next read; the others are saved', async () => {
    const broken = addRun(1);
    upload(broken, Object.assign(new Error('Server Error'), { status: 500 }));
    uploadResult(addRun(2));
    const res = await view();
    expect(res.runs).toHaveLength(1);
    expect(res.read_failures).toEqual([{ repo: 'acme/api', message: 'GitHub answered 500: Server Error' }]);
    world().zips.set(11, zipOf(resultOf(broken)));
    const next = await view();
    expect([next.runs.length, next.read_failures]).toEqual([2, []]);
  });

  it('a deleted agent keeps its runs with its name; another workspace sees nothing', async () => {
    uploadResult(addRun(1));
    await view();
    expect((await foreignApp.inject({ method: 'GET', url: `/ci-runs?agent_id=${agent}` })).statusCode).toBe(404);
    github.calls = [];
    expect(await view('refresh=true', foreignApp)).toMatchObject({ runs: [], installations_total: 0 });
    expect(github.calls).toEqual([]);

    await db().delete(t.agents).where(eq(t.agents.id, agent));
    expect(await view()).toMatchObject({
      runs: [{ agent_id: null, agent: 'Security', findings_count: 2 }],
      installations_total: 0,
    });
  });

  it('AC-38: 50 rows at first, more on request; a bad query → 422', async () => {
    for (let id = 1; id <= 55; id += 1) {
      addRun(id, { conclusion: 'failure', started_at: new Date(Date.UTC(2026, 11, 20, 0, id)).toISOString() });
    }
    const first = await view();
    expect([first.runs.length, first.has_more]).toEqual([50, true]);
    expect(first.runs[0]!.run_url).toMatch(/\/55$/);
    const more = await view('limit=100');
    expect([more.runs.length, more.has_more]).toEqual([55, false]);
    for (const query of ['limit=0', 'limit=x', 'agent_id=1', 'refresh=yes']) {
      expect((await app.inject({ method: 'GET', url: `/ci-runs?${query}` })).statusCode, query).toBe(422);
    }
  });
});
