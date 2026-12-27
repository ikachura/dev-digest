import type {
  EvalAlert,
  EvalMetric,
  EvalRunRecord,
  EvalScore,
  EvalTrendPoint,
} from '@devdigest/shared';
import { deltaOf, pairCases } from './compare.domain.js';
import { ALERT_POINTS } from './constants.js';

/** Changes over time of one agent (SPEC-11 AC-52, AC-53, AC-57, AC-59). Runs are NEWEST FIRST. */

const METRICS: readonly EvalMetric[] = ['recall', 'precision', 'citation_accuracy'];

/** `0.30 - 0.28` is a little less than 0.02; this is far below any real difference. */
const FLOAT_ERROR = 1e-9;

/** The runs that metrics, deltas and the trend are made from. */
export function doneRuns(runs: readonly EvalRunRecord[]): EvalRunRecord[] {
  return runs.filter((r) => r.kind === 'full' && r.status === 'done');
}

/** Why two runs cannot be compared: another case set comes first, then other scoring rules. */
function breakBetween(a: EvalRunRecord, b: EvalRunRecord): EvalTrendPoint['break_before'] {
  if (a.dataset_version !== b.dataset_version) return 'dataset';
  return a.scoring_version !== b.scoring_version ? 'scoring' : null;
}

/**
 * The newest comparable run before `run`.
 * @param runs all runs of the agent, not only those of a period
 */
export function earlierComparable(
  run: EvalRunRecord,
  runs: readonly EvalRunRecord[],
): EvalRunRecord | null {
  const done = doneRuns(runs);
  const position = done.findIndex((r) => r.id === run.id);
  if (position < 0) return null;
  return done.slice(position + 1).find((r) => breakBetween(r, run) === null) ?? null;
}

/** Null when no metric lost enough. The cases are those that passed before and failed now. */
export function alertOf(
  newer: { run: EvalRunRecord; cases: EvalScore['cases'] },
  older: { run: EvalRunRecord; cases: EvalScore['cases'] },
): EvalAlert | null {
  const delta = deltaOf(newer.run, older.run);
  const metrics = METRICS.flatMap((metric) => {
    const change = delta[metric];
    const points = change === null ? 0 : -change * 100;
    return points >= ALERT_POINTS - FLOAT_ERROR ? [{ metric, points }] : [];
  });
  if (metrics.length === 0) return null;
  return {
    metrics,
    from_version: older.run.agent_version,
    to_version: newer.run.agent_version,
    cases: pairCases(older.cases, newer.cases).flatMap(({ left, right }) =>
      left?.state === 'passed' && right?.state === 'failed' ? [right.name] : [],
    ),
  };
}

/** One point per `done` run, oldest first. A metric without a value stays null. */
export function trendOf(runs: readonly EvalRunRecord[]): EvalTrendPoint[] {
  return doneRuns(runs)
    .reverse()
    .map((run, i, points) => ({
      run_id: run.id,
      ran_at: run.ran_at,
      recall: run.score?.recall ?? null,
      precision: run.score?.precision ?? null,
      citation_accuracy: run.score?.citation_accuracy ?? null,
      model: run.model,
      agent_version: run.agent_version,
      dataset_version: run.dataset_version!, // null only for case runs
      cost_usd: run.cost_usd,
      cost_estimated: run.cost_estimated,
      trials: run.trials,
      break_before: i === 0 ? null : breakBetween(points[i - 1]!, run),
    }));
}
