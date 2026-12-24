import {
  ApiError,
  ToolError,
  type AgentInfo,
  type ApiClient,
  type ReviewInfo,
  type RunInfo,
} from './api-client.js';
import type { Config } from './config.js';
import { runErrorText } from './format.js';
import type { ResolvedPr, Resolver } from './resolve.js';

/**
 * Start (or join) one review run and wait for it. Every new run costs money,
 * so the rules live in code: one agent per call, never two runs for the same
 * PR and agent, a per-process budget, and no retry of the POST.
 */

const POLL_INTERVAL_MS = 4_000;
const MAX_POLL_FAILURES = 5;

export type Sleep = (ms: number, signal?: AbortSignal) => Promise<void>;

export interface RunReviewDeps {
  api: ApiClient;
  resolver: Resolver;
  config: Pick<Config, 'runTimeoutMs' | 'maxRuns'>;
  sleep: Sleep;
  now: () => number;
}

export interface RunReviewInput {
  repo: string;
  pr: number;
  agent: string;
}

export interface RunReviewOptions {
  /** Aborted when the client cancels: waiting stops, the DevDigest run goes on. */
  signal?: AbortSignal;
  onProgress?: (elapsedMs: number, agentName: string) => void;
}

export type RunReviewResult =
  | { status: 'running'; runId: string }
  | { status: 'done'; started: 'new' | 'joined'; pr: ResolvedPr; run: RunInfo; review: ReviewInfo };

const READ_LATER = 'The run may still finish: call get_findings with this run_id in about a minute; do not start another run.';

// ---- states shared with get_findings --------------------------------------

/** Throws for a run that ended without a result; returns otherwise. */
export function assertRunUsable(run: RunInfo): void {
  if (run.status === 'failed') {
    throw new ToolError(
      `The review run failed: ${runErrorText(run.error)}. Tell the user the reason before starting another run.`,
      { status: 'failed', runId: run.run_id },
    );
  }
  if (run.status === 'cancelled') {
    throw new ToolError(
      'Run was cancelled in DevDigest, so it has no result. Start a new run only if the user wants one.',
      { status: 'cancelled', runId: run.run_id },
    );
  }
}

/** The review a finished run produced. */
export function reviewOfRun(reviews: readonly ReviewInfo[], runId: string): ReviewInfo {
  const review = reviews.find((r) => r.run_id === runId && r.kind === 'review');
  if (review) return review;
  throw new ToolError(
    'The run finished, but its review no longer exists (deleted in DevDigest). ' +
      'Call get_findings without run_id for the latest review.',
    { runId },
  );
}

// ---- cancellation ---------------------------------------------------------

/** Settles with `promise`, or rejects as soon as `signal` aborts. */
function orAborted<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(signal.reason as Error);
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

// ---- runner ---------------------------------------------------------------

interface StartedRun {
  runId: string;
  started: 'new' | 'joined';
}

/** A start in progress, shared by all calls for the same PR and agent. */
interface PendingStart {
  promise: Promise<StartedRun> | undefined;
  /** Calls still waiting; at zero nobody wants the run and it is not started. */
  waiters: number;
}

function reasonOf(err: unknown): string {
  if (!(err instanceof ApiError)) return 'unexpected error';
  if (err.kind === 'timeout') return 'timed out';
  if (err.kind === 'unreachable') return 'connection lost';
  return err.httpStatus === undefined ? 'unexpected response' : `HTTP ${err.httpStatus}`;
}

export type RunReview = (input: RunReviewInput, opts?: RunReviewOptions) => Promise<RunReviewResult>;

export function createRunReview({ api, resolver, config, sleep, now }: RunReviewDeps): RunReview {
  const pendingStarts = new Map<string, PendingStart>();
  let runsStarted = 0;

  async function startNewRun(pr: ResolvedPr, agent: AgentInfo): Promise<StartedRun> {
    // Reserved before the await, so parallel starts cannot exceed the limit.
    if (runsStarted >= config.maxRuns) {
      throw new ToolError(
        `Run limit reached: this server session may start ${config.maxRuns} review run(s). ` +
          'The user can restart the MCP server or raise DEVDIGEST_MCP_MAX_RUNS. Existing reviews: get_findings.',
      );
    }
    runsStarted += 1;
    try {
      const { runs } = await api.startReview(pr.id, agent.id);
      const run = runs.find((r) => r.agent_id === agent.id);
      if (run) return { runId: run.run_id, started: 'new' };
    } catch (err) {
      if (err instanceof ApiError && err.notProcessed) {
        runsStarted -= 1; // certainly not started: give the slot back
        throw err;
      }
      throw new ToolError(
        `No clear answer from the DevDigest API to the start request (${reasonOf(err)}). ` +
          'The run may have started: check get_findings for this pull request before retrying.',
        { cause: err },
      );
    }
    throw new ToolError(
      'DevDigest accepted the request but reported no run for this agent. Check get_findings before retrying.',
    );
  }

  async function begin(pr: ResolvedPr, agent: AgentInfo, abandon: () => boolean): Promise<StartedRun> {
    const detail = await api.getPull(pr.id);
    if (detail.files.length === 0) {
      throw new ToolError(
        `Review not started: no diff is available for ${pr.label}. ` +
          'Ask the user to check the GitHub token in DevDigest Settings, then retry.',
      );
    }
    // The API falls back to these patches when `git diff` fails; without any it
    // would review an empty diff, spend money and look clean.
    if (!detail.files.some((f) => f.has_patch)) {
      throw new ToolError(
        `Review not started: GitHub returned no diff text for any file of ${pr.label} ` +
          '(only binary, renamed or very large files). Review this pull request another way.',
      );
    }
    const active = (await api.listActiveRuns(pr.id)).find((r) => r.agent_id === agent.id);
    if (active) return { runId: active.run_id, started: 'joined' };
    if (abandon()) throw new ToolError('Cancelled before the review was started.');
    return startNewRun(pr, agent);
  }

  /**
   * One start at a time per PR and agent. It ignores the callers' signals once
   * it is under way: aborting a POST in flight would leave its outcome unknown,
   * and another caller may be waiting for the same run.
   */
  async function startOrJoin(
    pr: ResolvedPr,
    agent: AgentInfo,
    signal: AbortSignal | undefined,
  ): Promise<StartedRun> {
    signal?.throwIfAborted();
    const key = `${pr.id}:${agent.id}`;
    const existing = pendingStarts.get(key);
    const pending: PendingStart = existing ?? { waiters: 0, promise: undefined };
    if (!pending.promise) {
      const forget = (): void => void pendingStarts.delete(key);
      const promise = begin(pr, agent, () => {
        if (pending.waiters > 0) return false;
        forget(); // now, so that a new call starts afresh instead of sharing this failure
        return true;
      });
      pending.promise = promise;
      pendingStarts.set(key, pending);
      const settled = (): void => {
        if (pendingStarts.get(key) === pending) forget();
      };
      promise.then(settled, settled);
    }

    pending.waiters += 1;
    try {
      const run = await orAborted(pending.promise, signal);
      return existing ? { ...run, started: 'joined' } : run;
    } finally {
      pending.waiters -= 1;
    }
  }

  /** One look at the run; the review when it is done, null while it is running. */
  async function poll(
    prId: string,
    runId: string,
    signal: AbortSignal | undefined,
  ): Promise<{ run: RunInfo; review: ReviewInfo } | null> {
    const run = (await api.listRuns(prId, signal)).find((r) => r.run_id === runId);
    if (!run) {
      throw new ToolError('The run no longer exists: it was deleted in DevDigest while it was running. ' +
          'Call get_findings without run_id for the latest review; start a new run only if the user wants one.', {
        runId,
      });
    }
    assertRunUsable(run);
    if (run.status !== 'done') return null;
    return { run, review: reviewOfRun(await api.listReviews(prId, signal), runId) };
  }

  return async function runReview(input, { signal, onProgress } = {}) {
    const repo = await resolver.resolveRepo(input.repo, signal);
    const agent = await resolver.resolveAgent(input.agent, { requireEnabled: true }, signal);
    const pr = await resolver.resolvePrFresh(repo, input.pr, signal);
    const { runId, started } = await startOrJoin(pr, agent, signal);

    const startedAt = now();
    const deadline = startedAt + config.runTimeoutMs;
    let failures = 0;
    let wait = POLL_INTERVAL_MS;
    for (;;) {
      await orAborted(sleep(Math.min(wait, Math.max(0, deadline - now())), signal), signal);
      wait = POLL_INTERVAL_MS;
      onProgress?.(now() - startedAt, agent.name);
      let lastFailure: ApiError | undefined;
      try {
        const result = await poll(pr.id, runId, signal);
        if (result) return { status: 'done', started, pr, ...result };
        failures = 0;
      } catch (err) {
        if (!(err instanceof ApiError)) throw err;
        failures += 1;
        if (!err.transient || failures >= MAX_POLL_FAILURES) {
          throw new ToolError(`${err.message} ${READ_LATER}`, { runId, cause: err });
        }
        lastFailure = err;
        wait = Math.max(wait, err.retryAfterMs ?? 0);
      }
      if (now() >= deadline) {
        // An unreadable state is not "still running".
        if (lastFailure) throw new ToolError(`${lastFailure.message} ${READ_LATER}`, { runId, cause: lastFailure });
        return { status: 'running', runId };
      }
    }
  };
}
