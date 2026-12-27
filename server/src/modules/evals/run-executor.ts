import PQueue from 'p-queue';
import {
  parseUnifiedDiff,
  type EvalCaseSnapshot,
  type EvalConfig,
  type LLMProvider,
} from '@devdigest/shared';
import { reviewPullRequest, type ReviewOutcome } from '@devdigest/reviewer-core';
import { TimeoutError } from '../../platform/resilience.js';
import type { Logger } from '../reviews/run-executor.js';
import { taskLine } from '../reviews/helpers.js';
import { MAX_PARALLEL_TRIALS, MODEL_CALL_ATTEMPTS, MODEL_CALL_TIMEOUT_MS } from './constants.js';
import {
  outcomeOf,
  stopReason,
  type EndedTrial,
  type EvalRunEnd,
  type EvalRunStore,
  type EvalTrialEnd,
} from './progress.domain.js';
import { withoutValues } from './repository/db-error.js';
import { scoreRun, scoreTrial, type ScoredTrial } from './scoring.domain.js';

/** In place of the number, title and author of a pull request (AC-24). */
const NEUTRAL_PULL = { number: 1, title: 'Pull request', author: 'a contributor' };

/** Longest saved error of a trial. */
const MAX_ERROR_CHARS = 2000;

/** NUL and lone surrogates: Postgres refuses them in `text` and `jsonb`. */
const UNSTORABLE = /[\0\p{Cs}]/gu;

/** A saved launch. The executor works from it alone. */
export interface EvalLaunch {
  runId: string;
  config: EvalConfig;
  cases: EvalCaseSnapshot[];
  /** Trials per case. */
  trials: number;
  /** The provider that was checked at the launch. */
  llm: LLMProvider;
}

/** A run in this process. */
interface ActiveRun extends EvalLaunch {
  /** Trials that have not started, in the order of their start. */
  waiting: { snapshot: EvalCaseSnapshot; trial: number }[];
  /** Places in the queue that will take one of `waiting`. */
  queued: number;
  /** In the order of ending; also the trials whose result could not be saved. */
  ended: EndedTrial[];
  saved: ScoredTrial[];
  lastError: string | null;
  /** Aborted when the user cancels; a waiting model call ends at once. */
  cancel: AbortController;
  /** `gone` = the database says that it is not running; `broken` = the database failed. */
  halted: 'gone' | 'broken' | null;
}

/**
 * Runs the trials of eval runs in the background (SPEC-11). Exists once per app: all runs
 * share one queue, so together they have at most MAX_PARALLEL_TRIALS trials in progress.
 */
export class EvalRunExecutor {
  private queue = new PQueue({ concurrency: MAX_PARALLEL_TRIALS });
  private active = new Map<string, ActiveRun>();

  constructor(
    private store: EvalRunStore,
    private logger?: Logger,
  ) {}

  /** Run all trials and end the run. Never rejects. */
  async execute(launch: EvalLaunch): Promise<void> {
    const cases = structuredClone(launch.cases);
    const run: ActiveRun = {
      ...launch,
      config: structuredClone(launch.config),
      cases,
      // Trial 1 of all cases, then trial 2: a run that stops early has seen most cases.
      waiting: Array.from({ length: launch.trials }, (_, i) =>
        cases.map((snapshot) => ({ snapshot, trial: i + 1 })),
      ).flat(),
      queued: 0,
      ended: [],
      saved: [],
      lastError: null,
      cancel: new AbortController(),
      halted: null,
    };
    this.active.set(run.runId, run);
    try {
      // A run puts at most as many trials into the queue as can run at once, so a large run
      // does not block a small one.
      const worker = async () => {
        // Without a trial of its own a place would only delay the end of the run.
        while (mayStart(run) && run.queued < run.waiting.length) {
          run.queued++;
          await this.queue.add(() => this.nextTrial(run));
        }
      };
      await Promise.all(Array.from({ length: MAX_PARALLEL_TRIALS }, worker));
      await this.end(run);
    } catch (err) {
      this.log(run, err, 'eval run: could not be ended');
    } finally {
      this.active.delete(run.runId);
    }
  }

  /** Stops new trials and model calls at once; the caller saves the new status. */
  cancel(runId: string): void {
    this.active.get(runId)?.cancel.abort();
  }

  private async nextTrial(run: ActiveRun): Promise<void> {
    // A stopped run keeps its places: no trial follows.
    if (!mayStart(run)) return;
    try {
      // From the database, so that deleting the agent stops the run too.
      if (!(await this.store.isRunning(run.runId))) run.halted ??= 'gone';
      // Asked again: other trials ended or the user cancelled during the read.
      const next = mayStart(run) ? run.waiting.shift() : undefined;
      if (!next) return;
      run.queued--;

      const end = await this.review(run, next.snapshot, next.trial);
      if (isCancelled(run)) return;
      // Before the save, so that no other trial starts after the limit was reached.
      run.ended.push({ ok: end.status === 'done', costUsd: end.costUsd });
      run.lastError = end.error ?? run.lastError;
      if (await this.store.saveTrial(run.runId, end)) {
        run.saved.push({ ...end, case_id: end.caseId });
      } else {
        run.halted ??= 'gone';
      }
    } catch (err) {
      run.halted = 'broken';
      this.log(run, err, 'eval run: stopped by an internal error');
    }
  }

  /** One trial. An error of the model or of the engine is its result, not a failure of the run. */
  private async review(
    run: ActiveRun,
    snapshot: EvalCaseSnapshot,
    trial: number,
  ): Promise<EvalTrialEnd> {
    const started = Date.now();
    const { config } = run;
    const costs = new CallCosts();
    let outcome: ReviewOutcome | null = null;
    let error: string | null = null;
    try {
      const description = [snapshot.input_meta.title, snapshot.input_meta.description]
        .filter((text) => text?.trim())
        .join('\n');
      outcome = await reviewPullRequest({
        systemPrompt: config.system_prompt,
        model: config.model,
        strategy: config.strategy,
        diff: parseUnifiedDiff(snapshot.input_diff),
        llm: withCosts(run.llm, costs, run.cancel.signal),
        ...(config.skills.length > 0 ? { skills: config.skills.map((s) => s.text) } : {}),
        ...(description ? { prDescription: description } : {}),
        task: taskLine(NEUTRAL_PULL),
        checkCancelled: () => run.cancel.signal.throwIfAborted(),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      error = message.slice(0, MAX_ERROR_CHARS).replace(UNSTORABLE, '');
    }
    const findings = storable(outcome?.review.findings ?? []);
    return {
      caseId: snapshot.case_id,
      trial,
      status: outcome ? 'done' : 'failed',
      findings,
      dropped: storable(outcome?.dropped ?? []),
      passed: outcome ? scoreTrial(snapshot.expected_output, findings).passed : null,
      error,
      durationMs: Date.now() - started,
      costUsd: costs.known,
      costEstimated: costs.estimated,
      costIncomplete: costs.incomplete,
    };
  }

  private async end(run: ActiveRun): Promise<void> {
    const end = endOf(run);
    try {
      await this.store.endRun(run.runId, end);
    } catch (err) {
      // One more try: a run that stays `running` blocks its agent.
      this.log(run, err, 'eval run: saving its end failed, trying again');
      await this.store.endRun(run.runId, end);
    }
    this.logger?.info(
      { evalRunId: run.runId, status: end.status, reason: end.reason, trials: run.saved.length },
      'eval run: ended',
    );
  }

  /** Never the text of prompts, skills or diffs. */
  private log(run: ActiveRun, err: unknown, msg: string): void {
    this.logger?.error({ evalRunId: run.runId, err: withoutValues(err).message }, msg);
  }
}

const isCancelled = (run: ActiveRun) => run.cancel.signal.aborted;

function mayStart(run: ActiveRun): boolean {
  return (
    !isCancelled(run) &&
    !run.halted &&
    run.waiting.length > 0 &&
    stopReason(run.ended, true) === null
  );
}

function endOf(run: ActiveRun): EvalRunEnd {
  if (isCancelled(run)) return { status: 'cancelled', reason: 'cancelled', error: null, score: null };
  const outcome = outcomeOf({
    total: run.cases.length * run.trials,
    finished: run.saved.filter((s) => s.status === 'done').length,
    ended: run.ended,
    trialsLeft: run.waiting.length > 0,
    broken: run.halted === 'broken',
  });
  const byFailures = outcome.reason === 'failures_in_a_row' || outcome.reason === 'trials_failed';
  return {
    ...outcome,
    error: byFailures ? run.lastError : null,
    score: outcome.status === 'failed' ? null : scoreRun(run.cases, run.trials, run.saved),
  };
}

/** What the calls of one trial cost, also when the trial fails in the end. */
class CallCosts {
  known: number | null = null;
  estimated = false;
  /** A call failed or reported no cost. */
  incomplete = false;

  add(call: { costUsd: number | null; costEstimated?: boolean }): void {
    if (call.costUsd === null) {
      this.incomplete = true;
      return;
    }
    this.known = (this.known ?? 0) + call.costUsd;
    if (call.costEstimated) this.estimated = true;
  }
}

class NoAnswer extends Error {
  constructor() {
    super(`The model did not answer: ${MODEL_CALL_ATTEMPTS} attempts of ${MODEL_CALL_TIMEOUT_MS / 60_000} minutes.`);
  }
}

/** No answer in time: by the limit here, or by the shorter one of the OpenAI and Anthropic adapters. */
const isSilence = (err: unknown) => err instanceof NoAnswer || err instanceof TimeoutError;

/**
 * The answer of a model call, but no longer than the time limit or a cancel. The call itself
 * cannot be stopped; what it answers later is ignored, an error included.
 */
async function answerInTime<T>(call: Promise<T>, cancelled: AbortSignal): Promise<T> {
  let stop!: (err: Error) => void;
  const stopped = new Promise<never>((_resolve, reject) => (stop = reject));
  const onCancel = () => stop(new Error('Run cancelled'));
  const timer = setTimeout(() => stop(new NoAnswer()), MODEL_CALL_TIMEOUT_MS);
  cancelled.addEventListener('abort', onCancel);
  try {
    return await Promise.race([call, stopped]);
  } finally {
    clearTimeout(timer);
    cancelled.removeEventListener('abort', onCancel);
  }
}

/**
 * The provider with a time limit per call. It also adds up the costs, because the engine
 * loses the known ones when one call fails or reports none.
 */
function withCosts(llm: LLMProvider, costs: CallCosts, cancelled: AbortSignal): LLMProvider {
  const counted = async <T extends Parameters<CallCosts['add']>[0]>(
    call: () => Promise<T>,
    attempt = 1,
  ): Promise<T> => {
    // The engine asks before a review call, but not before it translates an answer.
    cancelled.throwIfAborted();
    try {
      const result = await answerInTime(call(), cancelled);
      costs.add(result);
      return result;
    } catch (err) {
      // Also when the next attempt answers: the lost one may have been billed.
      costs.incomplete = true;
      if (isSilence(err) && attempt < MODEL_CALL_ATTEMPTS) return counted(call, attempt + 1);
      throw err;
    }
  };
  return {
    id: llm.id,
    listModels: () => llm.listModels(),
    embed: (texts) => llm.embed(texts),
    complete: (req) => counted(() => llm.complete(req)),
    completeStructured: (req) => counted(() => llm.completeStructured(req)),
  };
}

/** The same value without the characters that the database refuses, so a paid trial is kept. */
function storable<T>(value: T): T {
  return JSON.parse(JSON.stringify(value), (_key, v: unknown) =>
    typeof v === 'string' ? v.replace(UNSTORABLE, '') : v,
  ) as T;
}
