import type { EvalRunReason, EvalRunStatus, EvalScore, Finding } from '@devdigest/shared';
import { MAX_FAILURES_IN_A_ROW, RUN_COST_LIMIT_USD } from './constants.js';

/** A trial that ended with a review or with an error, as saved. */
export interface EvalTrialEnd {
  caseId: string;
  trial: number;
  status: 'done' | 'failed';
  findings: Finding[];
  dropped: { finding: Finding; reason: string }[];
  passed: boolean | null;
  error: string | null;
  durationMs: number;
  costUsd: number | null;
  costEstimated: boolean;
  costIncomplete: boolean;
}

export interface EvalRunEnd {
  status: Exclude<EvalRunStatus, 'running'>;
  reason: EvalRunReason | null;
  error: string | null;
  score: EvalScore | null;
}

/** What the executor needs from the database. */
export interface EvalRunStore {
  /** False also when the run was deleted. */
  isRunning(runId: string): Promise<boolean>;
  /** False and no change when the run is no longer running. */
  saveTrial(runId: string, trial: EvalTrialEnd): Promise<boolean>;
  /** No change when the run is no longer running. */
  endRun(runId: string, end: EvalRunEnd): Promise<void>;
}

/** A trial that ended, in the order of ending. */
export interface EndedTrial {
  ok: boolean;
  /** Sum of its known costs; null when none is known. */
  costUsd: number | null;
}

/** Ten trials of $0.1 add up to 0.9999999999999999. */
const ROUNDING = 1e-9;

/**
 * Why the run starts no more trials, or null. The first limit that was reached counts, and a
 * later success does not take it back (AC-29, AC-30).
 * @param trialsLeft trials that have not started; without any the cost limit stops nothing
 */
export function stopReason(
  ended: readonly EndedTrial[],
  trialsLeft: boolean,
): 'cost_limit' | 'failures_in_a_row' | null {
  let cost = 0;
  let failures = 0;
  for (const trial of ended) {
    cost += trial.costUsd ?? 0;
    failures = trial.ok ? 0 : failures + 1;
    if (trialsLeft && cost >= RUN_COST_LIMIT_USD - ROUNDING) return 'cost_limit';
    if (failures >= MAX_FAILURES_IN_A_ROW) return 'failures_in_a_row';
  }
  return null;
}

/** How a run ends that the user did not cancel (AC-31). */
export function outcomeOf(run: {
  total: number;
  /** Trials whose review is saved. */
  finished: number;
  ended: readonly EndedTrial[];
  trialsLeft: boolean;
  /** The run itself broke, for example the database. */
  broken: boolean;
}): { status: Extract<EvalRunStatus, 'done' | 'partial' | 'failed'>; reason: EvalRunReason | null } {
  if (run.finished === run.total) return { status: 'done', reason: null };
  return {
    status: run.finished > 0 ? 'partial' : 'failed',
    reason: run.broken ? 'internal_error' : (stopReason(run.ended, run.trialsLeft) ?? 'trials_failed'),
  };
}
