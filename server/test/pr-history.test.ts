import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthProvider, MergedPulls, SecretsProvider } from '@devdigest/shared';
import { PrHistory } from '@devdigest/shared';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { MockGitHubClient } from '../src/adapters/mocks.js';
import { OctokitGitHubClient } from '../src/adapters/github/octokit.js';
import {
  fetchMergedPulls,
  MAX_FILE_ROUNDS,
  type GraphqlFn,
} from '../src/adapters/github/merged-pulls.js';
import { buildPrHistory } from '../src/modules/blast/history.domain.js';
import { BlastRepository } from '../src/modules/blast/repository.js';

/** "Prior PRs touching these files": pure overlap rule, GraphQL reader, route. */

const pull = (number: number, merged_at: string, files: string[]) => ({
  number,
  title: `PR ${number}`,
  author: 'dev',
  merged_at,
  files,
});

describe('buildPrHistory', () => {
  const merged: MergedPulls = {
    pulls: [
      pull(9, '2026-12-20T00:00:00Z', ['a.ts']),
      pull(5, '2026-12-10T00:00:00Z', ['a.ts', 'b.ts']),
      pull(4, '2026-12-01T00:00:00Z', ['b.ts', 'c.ts', 'a.ts', 'a.ts']),
      pull(3, '2026-12-05T00:00:00Z', ['b.ts']),
      pull(2, '2026-11-01T00:00:00Z', ['other.ts']),
    ],
    truncated: false,
    current: { closed_at: '2026-12-10T00:00:00Z', files: ['a.ts', 'b.ts'] },
  };

  it('keeps PRs merged before this one that share a path, newest merge first', () => {
    const res = buildPrHistory(5, merged);
    expect(res.history.map((h) => [h.pr_number, h.files_overlap])).toEqual([
      [3, ['b.ts']],
      [4, ['a.ts', 'b.ts']],
    ]);
    // Not #5 itself and not #9, which was merged later.
    expect(res).toMatchObject({ checked: 3, truncated: false, unavailable: null });
    expect(PrHistory.parse(res)).toEqual(res);
  });

  it('counts every other merged PR while this one is open, never itself', () => {
    const open = { ...merged, current: { ...merged.current, closed_at: null } };
    expect(buildPrHistory(5, open).history.map((h) => h.pr_number)).toEqual([9, 3, 4]);
  });
});

describe('fetchMergedPulls', () => {
  const page = (paths: string[], endCursor: string | null = null) => ({
    pageInfo: { hasNextPage: endCursor !== null, endCursor },
    nodes: paths.map((path) => ({ path })),
  });
  const node = (number: number, files: ReturnType<typeof page>) => ({
    number,
    title: `PR ${number}`,
    mergedAt: '2026-12-01T00:00:00Z',
    author: null,
    files,
  });
  const repo = { owner: 'acme', name: 'api' };

  function fakeGraphql(replies: unknown[]) {
    const calls: { query: string; vars: Record<string, unknown> }[] = [];
    const fn = (async (query: string, vars: Record<string, unknown>) => {
      calls.push({ query, vars });
      return replies[Math.min(calls.length, replies.length) - 1];
    }) as GraphqlFn;
    return { fn, calls };
  }

  it('reads longer file lists in one extra request for all of them', async () => {
    const { fn, calls } = fakeGraphql([
      {
        repository: {
          pullRequest: { closedAt: null, files: page(['x.ts'], 'cx') },
          pullRequests: {
            pageInfo: { hasNextPage: false },
            nodes: [node(4, page(['a.ts'], 'c4')), node(3, page(['b.ts'])), null],
          },
        },
      },
      { repository: { p0: { files: page(['a2.ts']) }, p1: { files: page(['x2.ts']) } } },
    ]);
    const res = await fetchMergedPulls(fn, repo, { relativeTo: 7, limit: 50 });

    expect(calls).toHaveLength(2);
    expect(calls[0]!.vars).toEqual({ ...repo, number: 7, limit: 50 });
    expect(calls[1]!.vars).toEqual({ ...repo, c0: 'c4', c1: 'cx' });
    expect(calls[1]!.query).toContain('p0: pullRequest(number: 4)');
    expect(calls[1]!.query).toContain('p1: pullRequest(number: 7)');
    expect(res.pulls.map((p) => [p.number, p.files, p.author])).toEqual([
      [4, ['a.ts', 'a2.ts'], 'unknown'],
      [3, ['b.ts'], 'unknown'],
    ]);
    expect(res.current).toEqual({ closed_at: null, files: ['x.ts', 'x2.ts'] });
    expect(res.truncated).toBe(false);
  });

  it('stops after the round limit and says that the answer is cut', async () => {
    const { fn, calls } = fakeGraphql([
      {
        repository: {
          pullRequest: { closedAt: '2026-12-01T00:00:00Z', files: page(['a.ts'], 'c') },
          pullRequests: { pageInfo: { hasNextPage: false }, nodes: [node(4, page(['a.ts'], 'c'))] },
        },
      },
      { repository: { p0: { files: page(['more.ts'], 'c') } } },
    ]);
    const res = await fetchMergedPulls(fn, repo, { relativeTo: 4, limit: 50 });
    expect(calls).toHaveLength(1 + MAX_FILE_ROUNDS);
    expect(res.truncated).toBe(true);
    // The current PR is in the list too: its paths are collected once.
    expect(res.current.files).toHaveLength(1 + MAX_FILE_ROUNDS);
  });

  it('never takes an unread file list for an empty one', async () => {
    const first = (current: unknown, listed: unknown) => ({
      repository: {
        pullRequest: { closedAt: null, files: current },
        pullRequests: {
          pageInfo: { hasNextPage: false },
          nodes: [{ ...node(4, page([])), files: listed }],
        },
      },
    });
    const read = (...replies: unknown[]) =>
      fetchMergedPulls(fakeGraphql(replies).fn, repo, { relativeTo: 7, limit: 50 });

    expect((await read(first(page(['a.ts']), null))).truncated).toBe(true);
    const noCursor = { pageInfo: { hasNextPage: true, endCursor: null }, nodes: [] };
    expect((await read(first(page(['a.ts']), noCursor))).truncated).toBe(true);
    // Without the current PR's own list there is nothing to compare.
    await expect(read(first(null, page(['a.ts'])))).rejects.toThrow('#7');
  });

  it('keeps the first pages when a later round fails', async () => {
    let calls = 0;
    const fn = (async () => {
      if (calls++ > 0) throw new Error('502');
      return {
        repository: {
          pullRequest: { closedAt: null, files: page(['a.ts']) },
          pullRequests: { pageInfo: { hasNextPage: false }, nodes: [node(4, page(['a.ts'], 'c'))] },
        },
      };
    }) as GraphqlFn;
    const res = await fetchMergedPulls(fn, repo, { relativeTo: 7, limit: 50 });
    expect(res.pulls[0]!.files).toEqual(['a.ts']);
    expect(res.truncated).toBe(true);
  });

  it('says that older merged PRs exist', async () => {
    const { fn } = fakeGraphql([
      {
        repository: {
          pullRequest: { closedAt: null, files: page([]) },
          pullRequests: { pageInfo: { hasNextPage: true }, nodes: [] },
        },
      },
    ]);
    expect((await fetchMergedPulls(fn, repo, { relativeTo: 1, limit: 50 })).truncated).toBe(true);
  });
});

describe('OctokitGitHubClient.listMergedPulls', () => {
  afterEach(() => vi.unstubAllGlobals());
  const reply = (body: unknown) =>
    new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  const read = () =>
    new OctokitGitHubClient('t').listMergedPulls(
      { owner: 'acme', name: 'api' },
      { relativeTo: 7, limit: 50 },
    );

  it('sends the variables with a deadline signal that is not one of them', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      reply({
        data: {
          repository: {
            pullRequest: {
              closedAt: null,
              files: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [{ path: 'a.ts' }] },
            },
            pullRequests: { pageInfo: { hasNextPage: false }, nodes: [] },
          },
        },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    expect((await read()).current.files).toEqual(['a.ts']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0]![1];
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(init.body as string).variables).toEqual({
      owner: 'acme',
      name: 'api',
      number: 7,
      limit: 50,
    });
  });

  it('rejects on GraphQL errors even when partial data came back', async () => {
    vi.stubGlobal('fetch', async () =>
      reply({ data: { repository: null }, errors: [{ type: 'NOT_FOUND', message: 'no such repo' }] }),
    );
    await expect(read()).rejects.toThrow('no such repo');
  });
});

describe('GET /pulls/:id/history', () => {
  afterEach(() => vi.restoreAllMocks());

  const WS = '00000000-0000-4000-8000-000000000001';
  const PR_ID = '11111111-1111-4111-8111-111111111111';
  const config = loadConfig({
    ...process.env,
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
  } as NodeJS.ProcessEnv);
  const auth = {
    currentUser: async () => ({ id: 'u1' }),
    currentWorkspace: async () => ({ id: WS }),
  } as unknown as AuthProvider;
  const secrets = {
    get: async () => undefined,
    set: async () => undefined,
  } as unknown as SecretsProvider;

  async function call(github: MockGitHubClient | undefined, found = true) {
    const ref = vi
      .spyOn(BlastRepository.prototype, 'pullRefInWorkspace')
      .mockResolvedValue(found ? { number: 5, owner: 'acme', name: 'api' } : undefined);
    const app = await buildApp({ config, overrides: { auth, secrets, github } });
    const res = await app.inject({ method: 'GET', url: `/pulls/${PR_ID}/history` });
    await app.close();
    return { res, ref };
  }

  it('returns the overlapping PRs, scoped by workspace', async () => {
    const github = new MockGitHubClient({
      mergedPulls: {
        pulls: [pull(4, '2026-12-01T00:00:00Z', ['a.ts'])],
        truncated: true,
        current: { closed_at: null, files: ['a.ts'] },
      },
    });
    const list = vi.spyOn(github, 'listMergedPulls');
    const { res, ref } = await call(github);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      history: [{ pr_number: 4, files_overlap: ['a.ts'] }],
      checked: 1,
      truncated: true,
    });
    expect(ref).toHaveBeenCalledWith(WS, PR_ID);
    expect(list).toHaveBeenCalledWith({ owner: 'acme', name: 'api' }, { relativeTo: 5, limit: 50 });
  });

  it('unknown or foreign PR → 404 without a GitHub request', async () => {
    const github = new MockGitHubClient();
    const list = vi.spyOn(github, 'listMergedPulls');
    expect((await call(github, false)).res.statusCode).toBe(404);
    expect(list).not.toHaveBeenCalled();
  });

  it('GitHub failure and a missing token are states, not server errors', async () => {
    const failed = await call(new MockGitHubClient({ mergedPulls: new Error('boom') }));
    expect(failed.res.statusCode).toBe(200);
    expect(failed.res.json()).toMatchObject({ history: [], unavailable: 'github_error' });
    expect(failed.res.body).not.toContain('boom');

    const noToken = await call(undefined);
    expect(noToken.res.statusCode).toBe(200);
    expect(noToken.res.json()).toMatchObject({ history: [], unavailable: 'no_token' });
  });
});
