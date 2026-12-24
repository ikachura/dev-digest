import { describe, expect, it } from 'vitest';
import {
  AGENT_ID,
  DISABLED_AGENT_ID,
  FakeApi,
  OTHER_AGENT_ID,
  PR_ID,
  PR_NUMBER,
  REPO,
  REPO_ID,
  SECRET_PATCH,
  SECRET_PROMPT,
  apiError,
  connect,
  prDetail,
  pull,
  review,
  run,
  settle,
  uuid,
  type Reply,
} from './helpers/fake-api.js';

const ARGS = { repo: REPO, pr: PR_NUMBER, agent: 'Security Reviewer' };
const POST = `POST /pulls/${PR_ID}/review`;
const RUNS = `GET /pulls/${PR_ID}/runs`;
/** The id the fake gives to the first run it starts. */
const RUN_ID = uuid(100);

async function setup(prepare: (fake: FakeApi) => void = () => {}, config: Parameters<typeof connect>[1] = {}) {
  const fake = new FakeApi();
  prepare(fake);
  return { fake, ...(await connect(fake, config)) };
}

/** Hold the answer of `key` until `open()`. */
function gate(fake: FakeApi, key: string): () => void {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  fake.override(key, async () => {
    await opened;
    return undefined;
  });
  return open;
}

async function until(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !condition(); i += 1) await settle(1);
  expect(condition()).toBe(true);
}

describe('a new run', () => {
  it('refreshes the PR, starts one run, waits and returns the verdict', async () => {
    const { fake, call, clock } = await setup();
    const out = await call('run_agent_on_pr', { ...ARGS, agent: 'security reviewer' });
    expect(out.isError).toBe(false);
    expect(out.json).toMatchObject({
      status: 'done',
      started: 'new',
      pr: `${REPO}#${PR_NUMBER}`,
      run_id: RUN_ID,
      agent: 'Security Reviewer',
      verdict: 'request_changes',
      blockers: 1,
    });
    expect(out.json.findings).toHaveLength(1);
    expect(out.json.findings[0]).not.toHaveProperty('fix');
    expect(fake.posts.map((p) => p.body)).toEqual([{ agentId: AGENT_ID }]);
    const paths = fake.log.map((r) => `${r.method} ${r.path}`);
    expect(paths.indexOf(`GET /pulls/${PR_ID}`)).toBeLessThan(paths.indexOf(POST));
    expect(paths.indexOf(`GET /pulls/${PR_ID}`)).toBeGreaterThanOrEqual(0);
    expect(clock.sleeps).toEqual([4000]);
    expect(out.text).not.toContain(SECRET_PROMPT);
    expect(out.text).not.toContain(SECRET_PATCH);
  });

  it('accepts an agent id', async () => {
    const { fake, call } = await setup();
    await call('run_agent_on_pr', { ...ARGS, agent: OTHER_AGENT_ID });
    expect(fake.posts.map((p) => p.body)).toEqual([{ agentId: OTHER_AGENT_ID }]);
  });

  it('ignores the cached PR id and syncs again', async () => {
    const newId = uuid(77);
    const { fake, call } = await setup();
    await call('get_findings', { repo: REPO, pr: PR_NUMBER });
    fake.pulls = [pull({ id: newId })];
    await call('run_agent_on_pr', ARGS);
    expect(fake.count(`GET /repos/${REPO_ID}/pulls`)).toBe(2);
    expect(fake.posts.map((p) => p.path)).toEqual([`/pulls/${newId}/review`]);
  });
});

describe('refusals before spending money', () => {
  it.each([
    ['a disabled agent', 'Sleeping Reviewer', 'is disabled'],
    ['a disabled agent by id', DISABLED_AGENT_ID, 'is disabled'],
    ['an unknown agent', 'Nobody', 'Details: list_agents'],
  ])('refuses %s', async (_, name, message) => {
    const { fake, call } = await setup();
    const out = await call('run_agent_on_pr', { ...ARGS, agent: name });
    expect(out.isError).toBe(true);
    expect(out.json.message).toContain(message);
    expect(out.json.message).toContain('Style Reviewer');
    expect(fake.posts).toHaveLength(0);
  });

  it('asks for an id when the name is ambiguous', async () => {
    const { fake, call } = await setup((f) => (f.agents[1]!.name = 'Security Reviewer'));
    const out = await call('run_agent_on_pr', ARGS);
    expect(out.isError).toBe(true);
    expect(out.json.message).toContain(AGENT_ID);
    expect(out.json.message).toContain(OTHER_AGENT_ID);
    expect(fake.posts).toHaveLength(0);
  });

  it('does not start a review of an empty diff', async () => {
    const { fake, call } = await setup((f) => (f.detail = prDetail({ files: [] })));
    const out = await call('run_agent_on_pr', ARGS);
    expect(out.isError).toBe(true);
    expect(out.json.message).toContain('Review not started: no diff');
    expect(fake.posts).toHaveLength(0);
  });

  it.each([
    ['only files without a patch', [null, undefined], 0],
    ['at least one patch', [null, '@@ -1 +1 @@'], 1],
  ])('with %s sends %#', async (_, patches, posts) => {
    const files = patches.map((patch, i) => ({ path: `f${i}`, additions: 1, deletions: 0, patch }));
    const { fake, call } = await setup((f) => (f.detail = prDetail({ files })));
    const out = await call('run_agent_on_pr', ARGS);
    expect(fake.posts).toHaveLength(posts);
    expect(out.isError).toBe(posts === 0);
    if (posts === 0) expect(out.json.message).toContain('no diff text');
  });
});

describe('joining', () => {
  it('joins an active run of the same agent, even when over budget', async () => {
    const { fake, call } = await setup(
      (f) => {
        f.runs = [run({ run_id: uuid(5), status: 'running' })];
        f.override(RUNS, () => {
          f.runs[0]!.status = 'done';
          f.reviews = [review({ run_id: uuid(5) })];
          return undefined;
        });
      },
      { maxRuns: 0 },
    );
    const out = await call('run_agent_on_pr', ARGS);
    expect(fake.posts).toHaveLength(0);
    expect(out.json).toMatchObject({ status: 'done', started: 'joined', run_id: uuid(5) });
  });

  it('does not join a run of another agent', async () => {
    const { fake, call } = await setup((f) => {
      f.runs = [run({ run_id: uuid(5), agent_id: OTHER_AGENT_ID, status: 'running' })];
    });
    const out = await call('run_agent_on_pr', ARGS);
    expect(out.json).toMatchObject({ status: 'done', started: 'new', run_id: RUN_ID });
    expect(fake.posts).toHaveLength(1);
  });

  it('starts one run for two parallel calls', async () => {
    const { fake, call } = await setup();
    const results = await Promise.all([call('run_agent_on_pr', ARGS), call('run_agent_on_pr', ARGS)]);
    expect(fake.posts).toHaveLength(1);
    expect(results.map((r) => r.json.started).sort()).toEqual(['joined', 'new']);
    expect(results.map((r) => r.json.run_id)).toEqual([RUN_ID, RUN_ID]);
  });
});

describe('run budget', () => {
  it('refuses a new run when the budget is used up', async () => {
    const { fake, call } = await setup(() => {}, { maxRuns: 1 });
    await call('run_agent_on_pr', ARGS);
    const out = await call('run_agent_on_pr', ARGS);
    expect(out.isError).toBe(true);
    expect(out.json.message).toContain('Run limit reached');
    expect(out.json.message).toContain('DEVDIGEST_MCP_MAX_RUNS');
    expect(fake.posts).toHaveLength(1);
  });

  it('holds for parallel calls with different agents', async () => {
    const { fake, call } = await setup(() => {}, { maxRuns: 1 });
    const results = await Promise.all([
      call('run_agent_on_pr', ARGS),
      call('run_agent_on_pr', { ...ARGS, agent: 'Style Reviewer' }),
    ]);
    expect(fake.posts).toHaveLength(1);
    expect(results.filter((r) => r.isError)).toHaveLength(1);
  });

  it.each<[string, Reply]>([
    ['429', apiError(429, 'slow down')],
    ['422', apiError(422, 'bad')],
    ['a refused connection', 'refused'],
  ])('gives the slot back after %s on the start request', async (_, reply) => {
    const { fake, call } = await setup((f) => f.queue(POST, reply), { maxRuns: 1 });
    expect((await call('run_agent_on_pr', ARGS)).isError).toBe(true);
    expect((await call('run_agent_on_pr', ARGS)).json.status).toBe('done');
    expect(fake.posts).toHaveLength(2);
  });

  it.each<[string, Reply]>([
    ['500', apiError(500, 'boom')],
    ['a dropped connection', 'reset'],
    ['an unreadable answer', { raw: 'not json' }],
  ])('keeps the slot spent after %s and never retries the POST', async (_, reply) => {
    const { fake, call } = await setup((f) => f.queue(POST, reply), { maxRuns: 1 });
    const first = await call('run_agent_on_pr', ARGS);
    expect(first.isError).toBe(true);
    expect(first.json.message).toContain('The run may have started: check get_findings');
    expect(fake.posts).toHaveLength(1);
    expect((await call('run_agent_on_pr', ARGS)).json.message).toContain('Run limit reached');
    expect(fake.posts).toHaveLength(1);
  });
});

describe('how a run ends', () => {
  it.each([
    ['failed', 'model overloaded', 'model overloaded'],
    ['failed', null, 'no reason recorded; the API may have restarted'],
    ['cancelled', null, 'Run was cancelled in DevDigest'],
  ] as const)('%s (error: %s) is an error with the run id', async (status, error, message) => {
    const { call } = await setup((f) => (f.outcome = { status, error }));
    const out = await call('run_agent_on_pr', ARGS);
    expect(out.isError).toBe(true);
    expect(out.json).toMatchObject({ status, run_id: RUN_ID });
    expect(out.json.message).toContain(message);
  });

  it('returns "running" with the run id at the wait limit, without cancelling', async () => {
    const { fake, call, clock } = await setup((f) => (f.outcome = null), { runTimeoutMs: 10_000 });
    const out = await call('run_agent_on_pr', ARGS);
    expect(out.isError).toBe(false);
    expect(out.json).toMatchObject({ status: 'running', run_id: RUN_ID });
    expect(out.json.message).toContain('get_findings');
    expect(out.json).not.toHaveProperty('findings');
    expect(clock.sleeps).toEqual([4000, 4000, 2000]);
    expect(fake.posts.map((p) => p.path)).toEqual([`/pulls/${PR_ID}/review`]);
  });

  it('is an error, not "running", when the state is unreadable at the wait limit', async () => {
    const { call } = await setup((f) => f.override(RUNS, () => apiError(500, 'x')), { runTimeoutMs: 4000 });
    const out = await call('run_agent_on_pr', ARGS);
    expect(out.isError).toBe(true);
    expect(out.json.run_id).toBe(RUN_ID);
  });

  it('says when the run was deleted while waiting', async () => {
    const { call } = await setup((f) => f.override(RUNS, () => ({ body: [] })));
    const out = await call('run_agent_on_pr', ARGS);
    expect(out.isError).toBe(true);
    expect(out.json.run_id).toBe(RUN_ID);
    expect(out.json.message).toContain('deleted in DevDigest');
  });
});

describe('trouble while polling', () => {
  it('honours Retry-After on 429 and then succeeds', async () => {
    const { call, clock } = await setup((f) =>
      f.queue(RUNS, apiError(429, 'slow down', { 'retry-after': '30' })),
    );
    const out = await call('run_agent_on_pr', ARGS);
    expect(out.json.status).toBe('done');
    expect(clock.sleeps).toEqual([4000, 30_000]);
  });

  it('tolerates four transient failures in a row', async () => {
    const failures: Reply[] = [apiError(500, 'x'), 'refused', 'reset', apiError(503, 'x')];
    const { fake, call } = await setup((f) => f.queue(RUNS, ...failures));
    expect((await call('run_agent_on_pr', ARGS)).json.status).toBe('done');
    expect(fake.count(RUNS)).toBe(5);
  });

  it('gives up after five, with the run id and the get_findings hint', async () => {
    const { fake, call } = await setup((f) => f.override(RUNS, () => apiError(500, 'x')));
    const out = await call('run_agent_on_pr', ARGS);
    expect(out.isError).toBe(true);
    expect(out.json.run_id).toBe(RUN_ID);
    expect(out.json.message).toContain('get_findings with this run_id');
    expect(out.json.message).toContain('do not start another run');
    expect(fake.count(RUNS)).toBe(5);
    expect(fake.posts).toHaveLength(1);
  });

  it('gives up at once on an error that retrying cannot fix', async () => {
    const { fake, call } = await setup((f) => f.override(RUNS, () => apiError(404, 'gone')));
    const out = await call('run_agent_on_pr', ARGS);
    expect(out.isError).toBe(true);
    expect(out.json.run_id).toBe(RUN_ID);
    expect(fake.count(RUNS)).toBe(1);
  });
});

describe('progress', () => {
  it('is sent on each poll when the client asked for it', async () => {
    const { call } = await setup((f) => (f.outcome = null), { runTimeoutMs: 8000 });
    const seen: { progress: number; message?: string }[] = [];
    await call('run_agent_on_pr', ARGS, { onprogress: (p) => seen.push(p) });
    await settle();
    expect(seen).toEqual([
      { progress: 1, message: 'Security Reviewer is reviewing (4 s)' },
      { progress: 2, message: 'Security Reviewer is reviewing (8 s)' },
    ]);
  });

  it('is not sent otherwise', async () => {
    const { call, notifications } = await setup();
    await call('run_agent_on_pr', ARGS);
    await settle();
    expect(notifications).toEqual([]);
  });
});

describe('client cancel', () => {
  it('stops polling and leaves the DevDigest run going', async () => {
    const controller = new AbortController();
    const { fake, call } = await setup((f) => {
      f.outcome = null;
      let looks = 0;
      f.override(RUNS, () => {
        if (++looks === 2) controller.abort();
        return undefined;
      });
    });
    await expect(call('run_agent_on_pr', ARGS, { signal: controller.signal })).rejects.toThrow();
    await settle(50);
    expect(fake.count(RUNS)).toBe(2);
    expect(fake.posts.map((p) => p.path)).toEqual([`/pulls/${PR_ID}/review`]);
    expect(fake.runs[0]?.status).toBe('running');
  });

  it('starts nothing when every caller cancels before the POST, and a later call can start', async () => {
    const { fake, call } = await setup();
    const open = gate(fake, `GET /pulls/${PR_ID}`);
    const controllers = [new AbortController(), new AbortController()];
    const calls = controllers.map((c) =>
      call('run_agent_on_pr', ARGS, { signal: c.signal }).catch(() => 'cancelled'),
    );
    await until(() => fake.count(`GET /repos/${REPO_ID}/pulls`) === 2);
    await settle();
    controllers.forEach((c) => c.abort());
    await settle();
    open();
    await settle(50);
    expect(await Promise.all(calls)).toEqual(['cancelled', 'cancelled']);
    expect(fake.posts).toHaveLength(0);

    expect((await call('run_agent_on_pr', ARGS)).json).toMatchObject({ status: 'done', started: 'new' });
    expect(fake.posts).toHaveLength(1);
  });

  it('still starts the run for a caller that did not cancel', async () => {
    const { fake, call } = await setup();
    const open = gate(fake, `GET /pulls/${PR_ID}`);
    const controller = new AbortController();
    const cancelled = call('run_agent_on_pr', ARGS, { signal: controller.signal }).catch(() => 'cancelled');
    const kept = call('run_agent_on_pr', ARGS);
    await until(() => fake.count(`GET /repos/${REPO_ID}/pulls`) === 2);
    await settle();
    controller.abort();
    await settle();
    open();
    expect(await cancelled).toBe('cancelled');
    expect((await kept).json.status).toBe('done');
    expect(fake.posts).toHaveLength(1);
  });
});
