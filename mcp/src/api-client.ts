import { z } from 'zod';
import {
  Agent,
  ApiErrorBody,
  BlastRadius,
  ConventionCandidate,
  ConventionList,
  FindingRecord,
  PrDetail,
  PrFile,
  PrMeta,
  Repo,
  ReviewRecord,
  ReviewRunResponse,
  RunSummary,
} from '@devdigest/shared';
import { clean } from './format.js';

/**
 * The only place that talks HTTP. Every response is parsed with the shared
 * contract narrowed (`pick`) to the fields the tools use: extra or unrelated
 * fields never break a tool, a wrong shape of a used field is a clear error,
 * and data we must not return (`system_prompt`, `evidence_snippet`, patches)
 * is dropped here already.
 */

// ---- response shapes ------------------------------------------------------

const AgentInfo = Agent.pick({
  id: true,
  name: true,
  description: true,
  model: true,
  enabled: true,
  ci_fail_on: true,
  skill_count: true,
});
export type AgentInfo = z.infer<typeof AgentInfo>;

const RepoInfo = Repo.pick({ id: true, full_name: true });
export type RepoInfo = z.infer<typeof RepoInfo>;

const PullInfo = PrMeta.pick({ number: true }).extend({ id: z.string() });
export type PullInfo = z.infer<typeof PullInfo>;

const PullDetailInfo = PrDetail.pick({ number: true }).extend({
  // Only whether a patch exists: the text itself must not travel further.
  files: z.array(
    PrFile.pick({ path: true, patch: true }).transform(({ path, patch }) => ({ path, has_patch: !!patch })),
  ),
});
export type PullDetailInfo = z.infer<typeof PullDetailInfo>;

const RunInfo = RunSummary.pick({
  run_id: true,
  agent_id: true,
  agent_name: true,
  status: true,
  error: true,
  duration_ms: true,
  cost_usd: true,
  ran_at: true,
  blockers: true,
});
export type RunInfo = z.infer<typeof RunInfo>;

const ActiveRunInfo = RunSummary.pick({ run_id: true, agent_id: true });
export type ActiveRunInfo = z.infer<typeof ActiveRunInfo>;

const FindingInfo = FindingRecord.pick({
  severity: true,
  category: true,
  title: true,
  file: true,
  start_line: true,
  end_line: true,
  rationale: true,
  suggestion: true,
  confidence: true,
  dismissed_at: true,
});
export type FindingInfo = z.infer<typeof FindingInfo>;

const ReviewInfo = ReviewRecord.pick({
  agent_id: true,
  run_id: true,
  agent_name: true,
  kind: true,
  verdict: true,
  summary: true,
  score: true,
  created_at: true,
}).extend({ findings: z.array(FindingInfo) });
export type ReviewInfo = z.infer<typeof ReviewInfo>;

const StartedRuns = ReviewRunResponse.pick({ runs: true });
export type StartedRuns = z.infer<typeof StartedRuns>;

const ConventionItem = ConventionCandidate.pick({
  rule: true,
  evidence_path: true,
  evidence_start_line: true,
  evidence_end_line: true,
  confidence: true,
  accepted: true,
  status: true,
});
export type ConventionItem = z.infer<typeof ConventionItem>;

const ConventionsInfo = ConventionList.pick({ last_scan_at: true }).extend({
  items: z.array(ConventionItem),
});
export type ConventionsInfo = z.infer<typeof ConventionsInfo>;

// `file_facts` only feeds the graph in the web app.
const BlastInfo = BlastRadius.omit({ file_facts: true });
export type BlastInfo = z.infer<typeof BlastInfo>;

// ---- errors ---------------------------------------------------------------

/** A failure whose message tells the calling agent what to do next. */
export class ToolError extends Error {
  /** Machine-readable `status` of the error result. */
  readonly status: string | undefined;
  readonly runId: string | undefined;

  constructor(message: string, opts: { status?: string; runId?: string; cause?: unknown } = {}) {
    super(message, { cause: opts.cause });
    this.name = 'ToolError';
    this.status = opts.status;
    this.runId = opts.runId;
  }
}

export type ApiErrorKind = 'unreachable' | 'timeout' | 'http' | 'bad_response';

export class ApiError extends ToolError {
  readonly kind: ApiErrorKind;
  readonly httpStatus: number | undefined;
  readonly retryAfterMs: number | undefined;
  /** The API certainly did not act on the request (refused, or answered 4xx). */
  readonly notProcessed: boolean;

  constructor(
    message: string,
    opts: {
      kind: ApiErrorKind;
      notProcessed: boolean;
      httpStatus?: number;
      retryAfterMs?: number;
      cause?: unknown;
    },
  ) {
    super(message, { cause: opts.cause });
    this.name = 'ApiError';
    this.kind = opts.kind;
    this.notProcessed = opts.notProcessed;
    this.httpStatus = opts.httpStatus;
    this.retryAfterMs = opts.retryAfterMs;
  }

  /** Worth another try later: network trouble, 429 or 5xx. */
  get transient(): boolean {
    return (
      this.kind === 'unreachable' ||
      this.kind === 'timeout' ||
      (this.httpStatus !== undefined && (this.httpStatus === 429 || this.httpStatus >= 500))
    );
  }
}

/** The run is not on this PR: wrong arguments, or a cached PR id that is gone. */
export class RunNotOnPrError extends ToolError {}

/** Error codes raised before a connection exists, so nothing was sent. */
const NOT_CONNECTED: ReadonlySet<string> = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
]);

function neverConnected(err: unknown): boolean {
  const cause = err instanceof Error ? err.cause : undefined;
  return (
    typeof cause === 'object' &&
    cause !== null &&
    'code' in cause &&
    typeof cause.code === 'string' &&
    NOT_CONNECTED.has(cause.code)
  );
}

const DEFAULT_RETRY_AFTER_MS = 60_000;

/** `Retry-After` in seconds (what the API sends); anything else means one minute. */
function parseRetryAfter(header: string | null): number {
  return header !== null && /^\d{1,6}$/.test(header.trim())
    ? Math.max(1, Number(header)) * 1000
    : DEFAULT_RETRY_AFTER_MS;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined; // no contract accepts undefined, so this becomes a shape error
  }
}

function httpError(status: number, retryAfter: string | null, body: string): ApiError {
  const parsed = ApiErrorBody.safeParse(parseJson(body));
  const detail = parsed.success ? clean(parsed.data.error.message, 300) : '';
  const base = { kind: 'http', httpStatus: status, notProcessed: status < 500 } as const;
  if (status === 429) {
    const retryAfterMs = parseRetryAfter(retryAfter);
    return new ApiError(
      `DevDigest API rate limit reached. Wait ${retryAfterMs / 1000} seconds, then retry.`,
      { ...base, retryAfterMs },
    );
  }
  if (status >= 500) {
    return new ApiError(
      `DevDigest API error (HTTP ${status}). Ask the user to check the API log, then retry.`,
      base,
    );
  }
  return new ApiError(
    `DevDigest API rejected the request (HTTP ${status}): ${detail || 'no details'}. ` +
      (status === 404
        ? 'The item may have been deleted in DevDigest; check the arguments and retry once.'
        : 'Check the arguments.'),
    base,
  );
}

// ---- client ---------------------------------------------------------------

export interface ApiClient {
  readonly baseUrl: string;
  listAgents(signal?: AbortSignal): Promise<AgentInfo[]>;
  listRepos(signal?: AbortSignal): Promise<RepoInfo[]>;
  /** Also syncs recent PRs from GitHub (falls back to stored ones offline). */
  listPulls(repoId: string, signal?: AbortSignal): Promise<PullInfo[]>;
  /** Also refreshes the stored files that a review falls back to. */
  getPull(prId: string, signal?: AbortSignal): Promise<PullDetailInfo>;
  /** Starts a paid run. Sent at most once, never retried. */
  startReview(prId: string, agentId: string, signal?: AbortSignal): Promise<StartedRuns>;
  listRuns(prId: string, signal?: AbortSignal): Promise<RunInfo[]>;
  listActiveRuns(prId: string, signal?: AbortSignal): Promise<ActiveRunInfo[]>;
  listReviews(prId: string, signal?: AbortSignal): Promise<ReviewInfo[]>;
  listConventions(repoId: string, signal?: AbortSignal): Promise<ConventionsInfo>;
  /** Reads the ready index; call `getPull` first, it refreshes the changed files. */
  getBlastRadius(prId: string, signal?: AbortSignal): Promise<BlastInfo>;
}

export interface ApiClientOptions {
  baseUrl: string;
  fetch?: typeof globalThis.fetch;
  /** Observes raw body sizes; used by the token audit script. */
  onResponse?: (info: { method: string; path: string; chars: number }) => void;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const DETAIL_TIMEOUT_MS = 30_000;
const SYNC_TIMEOUT_MS = 60_000;

interface RequestOptions {
  signal: AbortSignal | undefined;
  timeoutMs?: number;
  body?: unknown;
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const { baseUrl, onResponse } = options;
  const doFetch = options.fetch ?? globalThis.fetch;

  async function request<S extends z.ZodTypeAny>(
    method: 'GET' | 'POST',
    path: string,
    schema: S,
    { signal, timeoutMs = DEFAULT_TIMEOUT_MS, body }: RequestOptions,
  ): Promise<z.output<S>> {
    signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(timeoutMs);
    let status: number;
    let ok: boolean;
    let retryAfter: string | null;
    let text: string;
    try {
      const res = await doFetch(`${baseUrl}${path}`, {
        method,
        redirect: 'error',
        headers: {
          accept: 'application/json',
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      ({ status, ok } = res);
      retryAfter = res.headers.get('retry-after');
      text = await res.text(); // inside the try: the timeout covers the body too
    } catch (err) {
      signal?.throwIfAborted(); // the caller cancelled: not an API problem
      if (timeout.aborted) {
        throw new ApiError(
          `DevDigest API at ${baseUrl} did not answer within ${timeoutMs / 1000} seconds. ` +
            'Retry; if it happens again, ask the user to check the API log.',
          { kind: 'timeout', notProcessed: false, cause: err },
        );
      }
      throw new ApiError(
        `DevDigest API is not reachable at ${baseUrl}. Ask the user to start it (./scripts/dev.sh), then retry.`,
        { kind: 'unreachable', notProcessed: neverConnected(err), cause: err },
      );
    }

    onResponse?.({ method, path, chars: text.length });
    if (!ok) throw httpError(status, retryAfter, text);

    const parsed = schema.safeParse(parseJson(text));
    if (!parsed.success) {
      const where = parsed.error.issues[0]?.path.join('.') || 'body';
      throw new ApiError(
        `Unexpected response from the DevDigest API (${method} ${path.replace(/[0-9a-f-]{36}/gi, ':id')}, at "${clean(where, 80)}"). ` +
          'The API and the MCP server may be different versions; ask the user to update and restart both.',
        { kind: 'bad_response', notProcessed: false, cause: parsed.error },
      );
    }
    return parsed.data;
  }

  const seg = encodeURIComponent;
  return {
    baseUrl,
    listAgents: (signal) => request('GET', '/agents', z.array(AgentInfo), { signal }),
    listRepos: (signal) => request('GET', '/repos', z.array(RepoInfo), { signal }),
    listPulls: (repoId, signal) =>
      request('GET', `/repos/${seg(repoId)}/pulls`, z.array(PullInfo), {
        signal,
        timeoutMs: SYNC_TIMEOUT_MS,
      }),
    getPull: (prId, signal) =>
      request('GET', `/pulls/${seg(prId)}`, PullDetailInfo, { signal, timeoutMs: DETAIL_TIMEOUT_MS }),
    startReview: (prId, agentId, signal) =>
      request('POST', `/pulls/${seg(prId)}/review`, StartedRuns, {
        signal,
        timeoutMs: DETAIL_TIMEOUT_MS,
        body: { agentId },
      }),
    listRuns: (prId, signal) => request('GET', `/pulls/${seg(prId)}/runs`, z.array(RunInfo), { signal }),
    listActiveRuns: (prId, signal) =>
      request('GET', `/pulls/${seg(prId)}/runs/active`, z.array(ActiveRunInfo), { signal }),
    listReviews: (prId, signal) =>
      request('GET', `/pulls/${seg(prId)}/reviews`, z.array(ReviewInfo), { signal }),
    listConventions: (repoId, signal) =>
      request('GET', `/repos/${seg(repoId)}/conventions`, ConventionsInfo, { signal }),
    getBlastRadius: (prId, signal) => request('GET', `/pulls/${seg(prId)}/blast`, BlastInfo, { signal }),
  };
}
