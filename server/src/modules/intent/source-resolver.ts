import type { GitHubClient, IntentSource, RepoRef } from '@devdigest/shared';
import { ConfigError } from '../../platform/errors.js';
import { readContainedFile } from '../../platform/contained-read.js';
import { SafeFetchError, type fetchPublicText } from '../../platform/safe-fetch.js';
import { DOC_FETCH_TIMEOUT_MS, MAX_DOC_BYTES, MAX_TOTAL_CHARS, RESOLVE_DEADLINE_MS } from './constants.js';
import {
  applyBudget,
  contentFromAddedPatch,
  htmlToText,
  type ResolvedSource,
} from './helpers.js';
import { docLinkRef, redactUrl, type DocLink, type IssueLink } from './links.domain.js';

/**
 * Intent source resolver (D6–D8): turns the PR's DB data and the links detected
 * in its body into `ResolvedSource`s (status + text), then applies the shared
 * text budget. Never throws for a single source — every failure becomes a
 * status on that source. GitHub is resolved lazily: only when a link needs it.
 *
 * Text read here is untrusted (PR author / third party). It never goes into
 * logs or source notes; refs keep origin + path only.
 */

export interface SourceResolverDeps {
  /** Lazy GitHub client (`container.github()`); throws ConfigError without a token. */
  github: () => Promise<GitHubClient>;
  /** Local clone of the repo (default branch), when there is one. */
  cloneRoot: string | null;
  fetchText: typeof fetchPublicText;
  /** Overall deadline for all linked sources (default RESOLVE_DEADLINE_MS; tests shorten it). */
  deadlineMs?: number;
}

export interface SourceResolverInput {
  repo: RepoRef;
  headSha: string;
  title: string;
  body: string | null;
  branch: string;
  commits: string[];
  files: { path: string; additions: number; deletions: number; patch: string | null }[];
  issueLinks: IssueLink[];
  docLinks: DocLink[];
}

const EXTERNAL_ACCEPT = 'text/markdown, text/plain;q=0.9, text/html;q=0.8';
const CLONE_NOTE = 'read from the local clone (default branch) — may be older than the PR';
const LOGIN_HINT = /(?:^|[/.\-_])(?:login|log-in|signin|sign-in|sign_in|auth|oauth|sso|session|accounts)(?:[/.\-_?]|$)/i;

const statusOf = (err: unknown): number | undefined => {
  const s = (err as { status?: unknown })?.status;
  return typeof s === 'number' ? s : undefined;
};

/** A short, text-free note for a GitHub failure. */
const githubNote = (err: unknown): string => {
  const s = statusOf(err);
  return s ? `GitHub answered HTTP ${s}` : 'GitHub request failed';
};

function dbSources(input: SourceResolverInput): ResolvedSource[] {
  const body = input.body?.trim() ? input.body : null;
  const out: ResolvedSource[] = [
    { kind: 'title', ref: 'title', status: 'used', chars: input.title.length, via: 'db', text: null },
    body
      ? { kind: 'description', ref: 'description', status: 'used', chars: body.length, via: 'db', text: body }
      : {
          kind: 'description',
          ref: 'description',
          status: 'not_found',
          chars: 0,
          via: 'db',
          note: 'the PR has no description',
          text: null,
        },
    { kind: 'branch', ref: 'branch', status: 'used', chars: input.branch.length, via: 'db', text: null },
  ];
  if (input.commits.length > 0) {
    out.push({
      kind: 'commits',
      ref: `${input.commits.length} commits`,
      status: 'used',
      chars: input.commits.reduce((n, c) => n + c.length, 0),
      via: 'db',
      text: null,
    });
  }
  if (input.files.length > 0) {
    out.push({
      kind: 'files',
      ref: `${input.files.length} files`,
      status: 'used',
      chars: input.files.reduce((n, f) => n + f.path.length, 0),
      via: 'db',
      text: null,
    });
  }
  return out;
}

async function resolveIssue(
  link: IssueLink,
  repo: RepoRef,
  github: () => Promise<GitHubClient>,
): Promise<ResolvedSource> {
  const base = { kind: 'issue' as const, ref: link.ref, via: 'github' as const };
  let gh: GitHubClient;
  try {
    gh = await github();
  } catch (err) {
    const note = err instanceof ConfigError ? 'GitHub token not configured' : githubNote(err);
    return { ...base, status: 'not_fetched', chars: 0, note, text: null };
  }
  try {
    const issue = await gh.getIssue(repo, link.number);
    const text = `# ${issue.title}\n\n${issue.body ?? ''}`.trim();
    return { ...base, status: 'used', chars: text.length, text };
  } catch (err) {
    if (statusOf(err) === 404 || statusOf(err) === 410) {
      return { ...base, status: 'not_found', chars: 0, note: 'issue not found', text: null };
    }
    if (err instanceof ConfigError) {
      return { ...base, status: 'not_fetched', chars: 0, note: 'GitHub token not configured', text: null };
    }
    return { ...base, status: 'error', chars: 0, note: githubNote(err), text: null };
  }
}

/** Repo doc at head: GitHub contents API → added-file patch → local clone (D6). */
async function resolveRepoDoc(
  link: Extract<DocLink, { kind: 'repo_doc' }>,
  input: SourceResolverInput,
  deps: SourceResolverDeps,
): Promise<ResolvedSource> {
  const ref = docLinkRef(link);
  const used = (text: string, via: 'github' | 'patch' | 'clone', note?: string): ResolvedSource => ({
    kind: 'repo_doc',
    ref,
    status: 'used',
    chars: text.length,
    via,
    ...(note ? { note } : {}),
    text,
  });

  let githubFailure: 'config' | 'error' | null = null;
  let githubErrNote: string | null = null;
  try {
    const gh = await deps.github();
    const file = await gh.getFileContent(input.repo, link.path, input.headSha);
    if (file) return used(file.content, 'github');
  } catch (err) {
    if (err instanceof ConfigError) githubFailure = 'config';
    else {
      githubFailure = 'error';
      githubErrNote = githubNote(err);
    }
  }

  const changed = input.files.find((f) => f.path === link.path);
  const fromPatch = changed?.patch ? contentFromAddedPatch(changed.patch) : null;
  if (fromPatch !== null) return used(fromPatch, 'patch');

  if (deps.cloneRoot) {
    const fromClone = await readContainedFile(deps.cloneRoot, link.path, { maxBytes: MAX_DOC_BYTES });
    if (fromClone !== null) return used(fromClone, 'clone', CLONE_NOTE);
  }

  if (githubFailure === 'config') {
    return { kind: 'repo_doc', ref, status: 'not_fetched', chars: 0, note: 'GitHub token not configured', text: null };
  }
  if (githubFailure === 'error') {
    return { kind: 'repo_doc', ref, status: 'error', chars: 0, via: 'github', note: githubErrNote, text: null };
  }
  return { kind: 'repo_doc', ref, status: 'not_found', chars: 0, note: 'file not found at the PR head', text: null };
}

/** External https doc through the SSRF-fenced fetcher (D7). */
async function resolveExternalDoc(
  link: Extract<DocLink, { kind: 'external_doc' }>,
  deps: SourceResolverDeps,
  signal: AbortSignal,
): Promise<ResolvedSource> {
  const ref = redactUrl(link.url);
  const base = { kind: 'external_doc' as const, ref, via: 'http' as const };
  try {
    const res = await deps.fetchText(link.url, {
      maxBytes: MAX_DOC_BYTES,
      timeoutMs: DOC_FETCH_TIMEOUT_MS,
      allowLoopbackUrls: false,
      accept: EXTERNAL_ACCEPT,
      signal,
    });
    const finalRef = redactUrl(res.finalUrl);
    if (finalRef !== ref) {
      const finalUrl = new URL(res.finalUrl);
      if (LOGIN_HINT.test(`${finalUrl.hostname}${finalUrl.pathname}`)) {
        return { ...base, status: 'not_fetched', chars: 0, note: 'redirected to a sign-in page', text: null };
      }
    }
    const text = /html/i.test(res.contentType) ? htmlToText(res.text) : res.text;
    if (!text.trim()) {
      return { ...base, status: 'not_found', chars: 0, note: 'empty document', text: null };
    }
    return { ...base, status: 'used', chars: text.length, text };
  } catch (err) {
    if (err instanceof SafeFetchError) {
      if (err.code === 'not_allowed' || (err.code === 'http_status' && (err.status === 401 || err.status === 403))) {
        return { ...base, status: 'not_fetched', chars: 0, note: err.message, text: null };
      }
      return { ...base, status: 'error', chars: 0, note: err.message, text: null };
    }
    return { ...base, status: 'error', chars: 0, note: 'fetch failed', text: null };
  }
}

/** The source a link gets when it did not settle in time (or threw unexpectedly). */
function unresolved(link: IssueLink | DocLink, note: string): ResolvedSource {
  if ('number' in link) return { kind: 'issue', ref: link.ref, status: 'error', chars: 0, note, text: null };
  const ref = link.kind === 'repo_doc' ? docLinkRef(link) : redactUrl(link.url);
  return { kind: link.kind, ref, status: 'error', chars: 0, note, text: null };
}

/** Settle `work` or, once `signal` aborts, a timed-out placeholder (the late result is dropped). */
function beforeDeadline(
  work: Promise<ResolvedSource>,
  link: IssueLink | DocLink,
  signal: AbortSignal,
): Promise<ResolvedSource> {
  const late = () => unresolved(link, 'timed out');
  if (signal.aborted) return Promise.resolve(late());
  return new Promise((resolve) => {
    const onAbort = () => resolve(late());
    signal.addEventListener('abort', onAbort, { once: true });
    void work.finally(() => signal.removeEventListener('abort', onAbort)).then(resolve, () => resolve(late()));
  });
}

/**
 * Resolve every source of one PR: title / description / branch / commits / files
 * (`via: db`), then linked issues, repo docs and external docs — the links
 * concurrently, under ONE overall deadline (`RESOLVE_DEADLINE_MS`, also passed
 * to the external fetcher), results kept in link order; then
 * `applyBudget(…, MAX_TOTAL_CHARS)` (description first, so it keeps its share).
 * Every detected link yields exactly one source; one that misses the deadline
 * is an `error` source noted "timed out".
 */
export async function resolveIntentSources(
  deps: SourceResolverDeps,
  input: SourceResolverInput,
): Promise<ResolvedSource[]> {
  let gh: Promise<GitHubClient> | undefined;
  const lazyGithub = (): Promise<GitHubClient> => (gh ??= deps.github());
  const lazyDeps: SourceResolverDeps = { ...deps, github: lazyGithub };

  const signal = AbortSignal.timeout(deps.deadlineMs ?? RESOLVE_DEADLINE_MS);
  const links: (IssueLink | DocLink)[] = [...input.issueLinks, ...input.docLinks];
  const settled = await Promise.allSettled(
    links.map((link) => {
      const work =
        'number' in link
          ? resolveIssue(link, input.repo, lazyGithub)
          : link.kind === 'repo_doc'
            ? resolveRepoDoc(link, input, lazyDeps)
            : resolveExternalDoc(link, lazyDeps, signal);
      return beforeDeadline(work, link, signal);
    }),
  );
  const linked = settled.map((r, i) =>
    r.status === 'fulfilled' ? r.value : unresolved(links[i]!, 'could not be resolved'),
  );
  return applyBudget([...dbSources(input), ...linked], MAX_TOTAL_CHARS);
}

/** A linked issue read whole; `reason` says why there is no text. */
export interface LinkedIssue {
  ref: string;
  text: string | null;
  reason: 'not_found' | 'no_token' | 'failed' | null;
}

/**
 * Only the linked issues of a PR, concurrently and under the same overall deadline.
 * The texts are not cut: the caller has a budget of its own and must know what it cuts.
 */
export async function resolveLinkedIssues(
  deps: Pick<SourceResolverDeps, 'github' | 'deadlineMs'>,
  repo: RepoRef,
  links: IssueLink[],
): Promise<LinkedIssue[]> {
  let hasToken = true;
  let gh: Promise<GitHubClient> | undefined;
  const lazyGithub = (): Promise<GitHubClient> =>
    (gh ??= deps.github().catch((err: unknown) => {
      if (err instanceof ConfigError) hasToken = false;
      throw err;
    }));

  const signal = AbortSignal.timeout(deps.deadlineMs ?? RESOLVE_DEADLINE_MS);
  return Promise.all(
    links.map(async (link): Promise<LinkedIssue> => {
      const { ref, status, text } = await beforeDeadline(
        resolveIssue(link, repo, lazyGithub),
        link,
        signal,
      );
      if (text !== null) return { ref, text, reason: null };
      if (status === 'not_found') return { ref, text, reason: 'not_found' };
      return { ref, text, reason: hasToken ? 'failed' : 'no_token' };
    }),
  );
}

/** Drop the text: what is stored / logged / returned to the client. */
export function toSourceRecords(sources: ResolvedSource[]): IntentSource[] {
  return sources.map(({ text: _text, ...s }) => s);
}
