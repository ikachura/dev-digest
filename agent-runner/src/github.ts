import type { GitHubReviewPayload } from '@devdigest/shared';
import { z } from 'zod';
import { RunnerError, errorKind } from './errors.js';
import type { PrContext } from './context.js';

/**
 * Thin GitHub REST client on the global `fetch` (Node 22), NOT octokit, so the
 * bundle stays small. `fetchImpl` is injectable: tests never reach the network.
 * An error keeps the status and drops the body, which is foreign text.
 */

export type FetchLike = typeof fetch;
type Repo = Pick<PrContext, 'apiUrl' | 'owner' | 'repo'>;
type Pull = Repo & Pick<PrContext, 'prNumber'>;

const TIMEOUT_MS = 30_000;
const JSON_TYPE = 'application/vnd.github+json';

/** GitHub refuses a review or comment body over 65,536 characters. */
const MAX_BODY = 65_000;

/** A comparison lists at most this many files, so a full list may be cut. */
export const MAX_COMPARED_FILES = 300;

function fitBody(body: string): string {
  if (body.length <= MAX_BODY) return body;
  // The cut may split an emoji in two; half of one is not valid text.
  const cut = body.slice(0, MAX_BODY).replace(/\p{Cs}$/u, '');
  return `${cut}\n\n_The review is longer than GitHub allows and was cut here._`;
}

const repoUrl = (r: Repo): string => `${r.apiUrl}/repos/${r.owner}/${r.repo}`;

/** One request with its body, which is read only after a success. */
async function send(
  what: string,
  url: string,
  token: string,
  opts: { accept?: string; post?: unknown },
  fetchImpl: FetchLike,
): Promise<{ status: number; ok: boolean; text: string }> {
  try {
    const res = await fetchImpl(url, {
      headers: {
        // An empty bearer is a 401 even for a public repository.
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        Accept: opts.accept ?? JSON_TYPE,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'devdigest-agent-runner',
        ...(opts.post === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(opts.post === undefined ? {} : { method: 'POST', body: JSON.stringify(opts.post) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return { status: res.status, ok: res.ok, text: res.ok ? await res.text() : '' };
  } catch (err) {
    const timedOut = (err as { name?: unknown } | null)?.name === 'TimeoutError';
    throw new RunnerError(
      `GitHub did not answer: ${what} (${timedOut ? 'over 30 seconds' : errorKind(err)})`,
    );
  }
}

const refused = (what: string, status: number) =>
  new RunnerError(`GitHub refused a request: ${what} (HTTP ${status})`);

async function getJson<T>(
  what: string,
  url: string,
  token: string,
  schema: z.ZodType<T>,
  fetchImpl: FetchLike,
): Promise<T> {
  const res = await send(what, url, token, {}, fetchImpl);
  if (!res.ok) throw refused(what, res.status);
  let json: unknown;
  try {
    json = JSON.parse(res.text);
  } catch {
    json = undefined;
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new RunnerError(`GitHub sent an unexpected answer: ${what}`);
  return parsed.data;
}

const Comparison = z.object({
  files: z.array(
    z.object({ filename: z.string(), status: z.string(), previous_filename: z.string().optional() }),
  ),
});

/**
 * Files changed by the commit that started the job, whatever the PR's head is now.
 * A renamed file counts with both names. `complete` is false when the list may be cut.
 */
export async function fetchChangedFiles(
  ctx: Repo & Pick<PrContext, 'baseSha' | 'headSha'>,
  token: string,
  fetchImpl: FetchLike = fetch,
): Promise<{ names: string[]; complete: boolean }> {
  const what = 'the list of changed files';
  const url = `${repoUrl(ctx)}/compare/${ctx.baseSha}...${ctx.headSha}`;
  const { files } = await getJson(what, url, token, Comparison, fetchImpl);
  return {
    names: files.flatMap((f) =>
      f.previous_filename === undefined ? [f.filename] : [f.filename, f.previous_filename],
    ),
    complete:
      files.length < MAX_COMPARED_FILES &&
      files.every((f) => f.status !== 'renamed' || f.previous_filename !== undefined),
  };
}

/** The PR's unified diff, of the head the PR has now: check `fetchHeadSha` after it. */
export async function fetchPrDiff(
  ctx: Pull,
  token: string,
  fetchImpl: FetchLike = fetch,
): Promise<string> {
  const what = 'the diff of the pull request';
  const url = `${repoUrl(ctx)}/pulls/${ctx.prNumber}`;
  const res = await send(what, url, token, { accept: 'application/vnd.github.v3.diff' }, fetchImpl);
  if (res.status === 406) {
    throw new RunnerError(
      'This pull request is too large to review: GitHub gives no diff over 20,000 lines or 300 files. ' +
        'Split it, or let an owner merge it.',
    );
  }
  if (!res.ok) throw refused(what, res.status);
  return res.text;
}

export async function fetchHeadSha(
  ctx: Pull,
  token: string,
  fetchImpl: FetchLike = fetch,
): Promise<string> {
  const schema = z.object({ head: z.object({ sha: z.string() }) });
  const url = `${repoUrl(ctx)}/pulls/${ctx.prNumber}`;
  return (await getJson('the head commit of the pull request', url, token, schema, fetchImpl)).head.sha;
}

/** Post a full review on the reviewed commit (body + event + inline comments). */
export async function postGithubReview(
  ctx: Pull & Pick<PrContext, 'headSha'>,
  token: string,
  payload: GitHubReviewPayload,
  fetchImpl: FetchLike = fetch,
): Promise<void> {
  const what = 'posting the review';
  const post = (body: unknown) =>
    send(what, `${repoUrl(ctx)}/pulls/${ctx.prNumber}/reviews`, token, { post: body }, fetchImpl);

  // The token of GitHub Actions is NOT permitted to APPROVE a PR (422), so an
  // APPROVE goes out as a COMMENT; the body still says "Approved".
  const event = payload.event === 'APPROVE' ? 'COMMENT' : payload.event;
  const base = { commit_id: ctx.headSha, body: fitBody(payload.body), event };
  const comments = payload.comments?.map((c) => ({ path: c.path, line: c.line, body: fitBody(c.body) }));

  let res = await post(comments?.length ? { ...base, comments } : base);
  // One inline comment that GitHub cannot place fails the WHOLE review with 422.
  // Every finding is in the body too, so only the anchors are lost without them.
  if (res.status === 422 && comments?.length) res = await post(base);
  if (!res.ok) throw refused(what, res.status);
}

/** Post a plain comment, which names the reviewed commit because GitHub does not. */
export async function postPrComment(
  ctx: Pull & Pick<PrContext, 'headSha'>,
  token: string,
  body: string,
  fetchImpl: FetchLike = fetch,
): Promise<void> {
  const what = 'posting the comment';
  const post = { body: `${fitBody(body)}\n\n_Reviewed commit: ${ctx.headSha}_` };
  const url = `${repoUrl(ctx)}/issues/${ctx.prNumber}/comments`;
  const res = await send(what, url, token, { post }, fetchImpl);
  if (!res.ok) throw refused(what, res.status);
}
