import type {
  EvalCaseSnapshot,
  EvalExpectation,
  EvalMetric,
  EvalRun,
  EvalScore,
  EvalTrialResult,
  Finding,
} from '@devdigest/shared';

/**
 * Scoring of eval runs (SPEC-11 AC-36 to AC-43): code only, no model, no database, no import
 * at run time. A change of these rules needs a new `SCORING_VERSION` (constants.ts).
 */

/** A finding that passed the grounding gate; only its place is scored. */
export type KeptFinding = Pick<Finding, 'file' | 'start_line' | 'end_line'>;

/** One trial of a run. Only `done` trials are counted. */
export interface ScoredTrial {
  case_id: string;
  /** From 1. */
  trial: number;
  status: EvalTrialResult['status'];
  /** Kept findings. */
  findings: readonly KeptFinding[];
  /** Dropped citations; only their number is used. */
  dropped: readonly unknown[];
}

export interface TrialScore {
  /** In the order of the expectations. */
  expectations: EvalTrialResult['expectations'];
  /** In the order of the kept findings. */
  matches: EvalTrialResult['findings'][number]['match'][];
  passed: boolean;
}

/** Same path, character by character, and at least one shared line. */
function touches(finding: KeptFinding, expectation: EvalExpectation): boolean {
  // As in the grounding gate, reversed lines of a finding are the same range.
  const first = Math.min(finding.start_line, finding.end_line);
  const last = Math.max(finding.start_line, finding.end_line);
  return (
    finding.file === expectation.file &&
    first <= expectation.end_line &&
    last >= expectation.start_line
  );
}

export function scoreTrial(
  expectations: readonly EvalExpectation[],
  kept: readonly KeptFinding[],
): TrialScore {
  const words = expectations.map((e) => {
    const touched = kept.some((f) => touches(f, e));
    if (e.type === 'must_find') return touched ? 'found' : 'missed';
    return touched ? 'flagged' : 'not_flagged';
  });
  const matches = kept.map((f) => {
    const touched = expectations.filter((e) => touches(f, e));
    if (touched.length === 0) return 'unlabelled';
    return touched.every((e) => e.type === 'must_find') ? 'correct' : 'wrong';
  });
  const passed =
    expectations.length === 0
      ? kept.length === 0
      : words.every((w) => w === 'found' || w === 'not_flagged');
  return { expectations: words, matches, passed };
}

/** Numbers of the finished trials that the metrics are divided from. */
interface Sums {
  mustFind: number;
  found: number;
  kept: number;
  correct: number;
  dropped: number;
}

type Metrics = Pick<EvalRun, EvalMetric>;

const divide = (part: number, whole: number) => (whole === 0 ? null : part / whole);

/** From sums, never from averages of cases or trials. */
function metricsOf(trials: readonly Sums[]): Metrics {
  const sum = (key: keyof Sums) => trials.reduce((total, t) => total + t[key], 0);
  const kept = sum('kept');
  return {
    recall: divide(sum('found'), sum('mustFind')),
    precision: divide(sum('correct'), kept),
    citation_accuracy: divide(kept, kept + sum('dropped')),
  };
}

function spreadOf(rounds: readonly Metrics[], metric: EvalMetric): [number, number] | null {
  const values = rounds.map((r) => r[metric]).filter((v) => v !== null);
  return values.length === 0 ? null : [Math.min(...values), Math.max(...values)];
}

/**
 * Score of a run from its snapshot and its trials.
 * @param trials trials per case, as launched
 */
export function scoreRun(
  cases: readonly EvalCaseSnapshot[],
  trials: number,
  results: readonly ScoredTrial[],
): EvalScore {
  const finished: (Sums & { trial: number })[] = [];

  const scoredCases = cases.map(({ case_id, content_key, name, expected_output }) => {
    const own = results.filter(
      (r) => r.case_id === case_id && r.status === 'done' && r.trial >= 1 && r.trial <= trials,
    );
    let passedTrials = 0;
    for (const result of own) {
      const score = scoreTrial(expected_output, result.findings);
      if (score.passed) passedTrials++;
      finished.push({
        trial: result.trial,
        mustFind: expected_output.filter((e) => e.type === 'must_find').length,
        found: score.expectations.filter((w) => w === 'found').length,
        kept: result.findings.length,
        correct: score.matches.filter((m) => m === 'correct').length,
        dropped: result.dropped.length,
      });
    }
    const state: EvalScore['cases'][number]['state'] =
      own.length < trials ? 'incomplete' : passedTrials === trials ? 'passed' : 'failed';
    return { case_id, content_key, name, state, passed_trials: passedTrials };
  });

  // Round n is trial n of all cases.
  const rounds = Array.from({ length: trials }, (_, i) =>
    metricsOf(finished.filter((t) => t.trial === i + 1)),
  );
  return {
    ...metricsOf(finished),
    traces_passed: scoredCases.filter((c) => c.state === 'passed').length,
    traces_total: cases.length,
    spread:
      trials > 1
        ? {
            recall: spreadOf(rounds, 'recall'),
            precision: spreadOf(rounds, 'precision'),
            citation_accuracy: spreadOf(rounds, 'citation_accuracy'),
          }
        : null,
    cases: scoredCases,
  };
}
