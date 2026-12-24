import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient } from '../src/api-client.js';
import {
  AGENT_ID,
  BASE_URL,
  FakeApi,
  PR_ID,
  REPO_ID,
  SECRET_PATCH,
  SECRET_PROMPT,
  SECRET_SNIPPET,
  apiError,
  blast,
  convention,
  review,
} from './helpers/fake-api.js';

function setup() {
  const fake = new FakeApi();
  return { fake, api: createApiClient({ baseUrl: BASE_URL, fetch: fake.fetch }) };
}

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  const err = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ApiError);
  return err as ApiError;
}

/** Every request timeout fires after a few ms; returns the delays the client asked for. */
function shortTimeouts(): number[] {
  const asked: number[] = [];
  const real = AbortSignal.timeout.bind(AbortSignal);
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    asked.push(ms);
    return real(5);
  });
  return asked;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('responses', () => {
  it('drops the data that must never be returned', async () => {
    const { fake, api } = setup();
    fake.reviews = [review()];
    fake.conventions = { items: [convention()], last_scan_at: null };
    const all = JSON.stringify(
      await Promise.all([
        api.listAgents(),
        api.getPull(PR_ID),
        api.listConventions(REPO_ID),
        api.listReviews(PR_ID),
      ]),
    );
    expect(all).toContain('Use named exports');
    for (const marker of [SECRET_PROMPT, SECRET_PATCH, SECRET_SNIPPET]) expect(all).not.toContain(marker);
  });

  it('reports a wrong shape of a used field, naming the field and not the id', async () => {
    const { fake, api } = setup();
    fake.queue(`GET /pulls/${PR_ID}/runs`, { body: [{ run_id: 5 }] });
    const err = await failure(api.listRuns(PR_ID));
    expect(err.kind).toBe('bad_response');
    expect(err.message).toContain('Unexpected response from the DevDigest API (GET /pulls/:id/runs, at "0.run_id")');
    expect(err.message).toContain('update and restart');
    expect(err.transient).toBe(false);
  });

  it('reads the blast radius without the graph-only facts, and rejects a wrong shape', async () => {
    const { fake, api } = setup();
    fake.blast = blast({ file_facts: [{ file: 'src/graph-only.ts', endpoints: [], crons: [] }] });
    const map = await api.getBlastRadius(PR_ID);
    expect(map.totals).toEqual({ symbols: 3, callers: 3, endpoints: 2, crons: 1 });
    expect(JSON.stringify(map)).not.toContain('graph-only');

    fake.queue(`GET /pulls/${PR_ID}/blast`, { body: { ...blast(), downstream: 'none' } });
    const err = await failure(api.getBlastRadius(PR_ID));
    expect(err).toMatchObject({ kind: 'bad_response' });
    expect(err.message).toContain('GET /pulls/:id/blast, at "downstream"');
  });

  it('treats a non-JSON answer as a wrong shape', async () => {
    const { fake, api } = setup();
    fake.queue('GET /agents', { raw: '<html>oops</html>' });
    expect((await failure(api.listAgents())).kind).toBe('bad_response');
  });
});

describe('HTTP errors', () => {
  it.each([
    [404, 'Pull request not found', /HTTP 404\): Pull request not found.*may have been deleted/, false, true],
    [422, 'agentId is invalid', /HTTP 422\): agentId is invalid.*Check the arguments/, false, true],
    [500, 'boom stack', /HTTP 500\).*check the API log/, true, false],
  ])('maps %i', async (status, apiMessage, expected, transient, notProcessed) => {
    const { fake, api } = setup();
    fake.queue('GET /agents', apiError(status, apiMessage));
    const err = await failure(api.listAgents());
    expect(err.message).toMatch(expected);
    expect(err).toMatchObject({ kind: 'http', httpStatus: status, transient, notProcessed });
    if (status >= 500) expect(err.message).not.toContain(apiMessage);
  });

  it('sanitises and caps the API message', async () => {
    const { fake, api } = setup();
    fake.queue('GET /agents', apiError(422, `bad\u001b[31m\u202e ${'x'.repeat(2000)}`));
    const { message } = await failure(api.listAgents());
    expect(message).not.toMatch(/[\u001b\u202e]/);
    expect(message.length).toBeLessThan(450);
  });

  it.each([
    ['7', 7],
    [undefined, 60],
    ['Wed, 21 Oct 2026 07:28:00 GMT', 60],
  ])('429 with Retry-After %s says to wait %i seconds', async (header, seconds) => {
    const { fake, api } = setup();
    fake.queue('GET /agents', apiError(429, 'slow down', header ? { 'retry-after': header } : undefined));
    const err = await failure(api.listAgents());
    expect(err.message).toContain(`Wait ${seconds} seconds`);
    expect(err).toMatchObject({ retryAfterMs: seconds * 1000, transient: true, notProcessed: true });
  });
});

describe('transport failures', () => {
  it('says how to start the API when nothing listens (real socket)', async () => {
    const { url, close } = await new FakeApi().listen();
    await close();
    const err = await failure(createApiClient({ baseUrl: url }).listAgents());
    expect(err.message).toBe(
      `DevDigest API is not reachable at ${url}. Ask the user to start it (./scripts/dev.sh), then retry.`,
    );
    expect(err).toMatchObject({ kind: 'unreachable', notProcessed: true });
  });

  it('does not claim a dropped connection was never processed', async () => {
    const { fake, api } = setup();
    fake.queue(`POST /pulls/${PR_ID}/review`, 'reset');
    expect(await failure(api.startReview(PR_ID, AGENT_ID))).toMatchObject({
      kind: 'unreachable',
      notProcessed: false,
    });
  });

  it('refuses to follow a redirect', async () => {
    const fake = new FakeApi();
    fake.queue('GET /agents', { status: 302, headers: { location: '/repos' }, body: '' });
    const { url, close } = await fake.listen();
    try {
      await failure(createApiClient({ baseUrl: url }).listAgents());
      expect(fake.count('GET /repos')).toBe(0);
    } finally {
      await close();
    }
  });

  it('times out a POST once, without retrying it', async () => {
    const { fake, api } = setup();
    fake.override(`POST /pulls/${PR_ID}/review`, () => 'hang');
    const asked = shortTimeouts();
    const err = await failure(api.startReview(PR_ID, AGENT_ID));
    expect(err.message).toContain('did not answer within 30 seconds');
    expect(err).toMatchObject({ kind: 'timeout', notProcessed: false });
    expect(asked).toEqual([30_000]);
    expect(fake.posts).toHaveLength(1);
    expect(fake.posts[0]?.body).toEqual({ agentId: AGENT_ID });
  });

  it('gives the pulls sync, the PR detail and other reads their own time limits', async () => {
    const { api } = setup();
    const asked = shortTimeouts();
    await api.listPulls(REPO_ID);
    await api.getPull(PR_ID);
    await api.listAgents();
    expect(asked).toEqual([60_000, 30_000, 15_000]);
  });

  it('passes a cancellation through instead of blaming the API', async () => {
    const { fake, api } = setup();
    fake.override('GET /agents', () => 'hang');
    const controller = new AbortController();
    const pending = api.listAgents(controller.signal);
    controller.abort(new Error('client gone'));
    await expect(pending).rejects.toThrow('client gone');
    await expect(pending).rejects.not.toBeInstanceOf(ApiError);
  });
});
