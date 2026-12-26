import { describe, it, expect } from 'vitest';
import {
  fetchChangedFiles,
  fetchHeadSha,
  fetchPrDiff,
  postGithubReview,
  postPrComment,
  type FetchLike,
} from './github.js';

const ctx = {
  apiUrl: 'https://github.example/api/v3',
  owner: 'acme',
  repo: 'widgets',
  prNumber: 42,
  baseSha: 'b'.repeat(40),
  headSha: 'a'.repeat(40),
};

/** Answers in order and records the requests. Nothing here reaches the network. */
function answers(...list: (Response | Error)[]) {
  const calls: { url: string; init: RequestInit; body: Record<string, unknown> }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init, body: init.body ? JSON.parse(String(init.body)) : {} });
    const next = list.shift();
    if (next instanceof Error) throw next;
    return next ?? new Response('{}');
  }) as unknown as FetchLike;
  return { fetchImpl, calls };
}

describe('reads', () => {
  it('uses the API address of the job, the token and a time limit', async () => {
    const { fetchImpl, calls } = answers(Response.json({ head: { sha: 'x' } }), new Response('diff'));
    expect(await fetchHeadSha(ctx, 'tok', fetchImpl)).toBe('x');
    expect(await fetchPrDiff(ctx, '', fetchImpl)).toBe('diff');
    expect(calls.map((c) => c.url)).toEqual(
      Array(2).fill('https://github.example/api/v3/repos/acme/widgets/pulls/42'),
    );
    expect(calls[0]!.init.headers).toMatchObject({ Authorization: 'Bearer tok' });
    expect(calls[1]!.init.headers).not.toHaveProperty('Authorization');
    for (const c of calls) expect(c.init.signal).toBeInstanceOf(AbortSignal);
  });

  it('counts a renamed file with both names', async () => {
    const files = [
      { filename: 'b', status: 'renamed', previous_filename: 'a' },
      { filename: 'c', status: 'added' },
    ];
    const { fetchImpl } = answers(Response.json({ files }));
    expect(await fetchChangedFiles(ctx, 't', fetchImpl)).toEqual({ names: ['b', 'a', 'c'], complete: true });
  });

  it.each([
    ['no list of files', Response.json({})],
    ['a file without a name', Response.json({ files: [{ status: 'added' }] })],
    ['text instead of JSON', new Response('<html>')],
  ])('fails on %s', async (_name, res) => {
    await expect(fetchChangedFiles(ctx, 't', answers(res).fetchImpl)).rejects.toThrow(/unexpected answer/);
  });

  it('says that the PR is too large only for a 406', async () => {
    const read = (status: number) =>
      fetchPrDiff(ctx, 't', answers(new Response('foreign text', { status })).fetchImpl);
    await expect(read(406)).rejects.toThrow(/too large to review/);
    await expect(read(403)).rejects.toThrow(/^GitHub refused a request: .*\(HTTP 403\)$/);
  });

  it('gives the kind of a network error, not its text', async () => {
    const refused = Object.assign(new TypeError('foreign text'), { cause: { code: 'ECONNREFUSED' } });
    const timeout = new DOMException('foreign text', 'TimeoutError');
    const read = (err: Error) => fetchHeadSha(ctx, 't', answers(err).fetchImpl);
    await expect(read(refused)).rejects.toThrow(/\(ECONNREFUSED\)$/);
    await expect(read(timeout as unknown as Error)).rejects.toThrow(/\(over 30 seconds\)$/);
  });
});

describe('posts', () => {
  const comments = [{ path: 'a.ts', line: 1, body: 'c' }];

  it('attaches the review to the reviewed commit, also in the retry without comments', async () => {
    const { fetchImpl, calls } = answers(new Response('', { status: 422 }));
    await postGithubReview(ctx, 't', { body: 'b', event: 'APPROVE', comments }, fetchImpl);
    const base = { commit_id: ctx.headSha, body: 'b', event: 'COMMENT' };
    expect(calls.map((c) => c.body)).toEqual([{ ...base, comments }, base]);
  });

  it('fails when the retry is refused too', async () => {
    const no = () => new Response('', { status: 422 });
    const { fetchImpl } = answers(no(), no());
    const review = { body: 'b', event: 'COMMENT' as const, comments };
    await expect(postGithubReview(ctx, 't', review, fetchImpl)).rejects.toThrow(/HTTP 422/);
  });

  it('cuts a long body without half a character and keeps the commit', async () => {
    const { fetchImpl, calls } = answers();
    await postPrComment(ctx, 't', `${'x'.repeat(64_999)}😀${'y'.repeat(5000)}`, fetchImpl);
    const body = String(calls[0]!.body.body);
    expect(body.length).toBeLessThan(65_536);
    expect(body).toMatch(/x\n\n_The review is longer.*was cut here\._\n\n_Reviewed commit: a{40}_$/);
  });
});
