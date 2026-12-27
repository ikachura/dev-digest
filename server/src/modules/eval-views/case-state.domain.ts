import type {
  EvalCase,
  EvalCaseMeta,
  EvalCaseResult,
  EvalCaseSnapshot,
  EvalCaseSummary,
  EvalExpectation,
  EvalTrialResult,
} from '@devdigest/shared';
import { contentKeyOf } from '../evals/content.domain.js';
import { scoreRun, scoreTrial } from '../evals/scoring.domain.js';

/** A case as it is stored. */
export interface SavedCase {
  id: string;
  agentId: string;
  findingId: string | null;
  name: string;
  inputDiff: string;
  inputMeta: EvalCaseMeta | null;
  expectedOutput: EvalExpectation[] | null;
  notes: string | null;
}

/**
 * The run that gives a case its last result: the newest ended full or case run in which all
 * trials of the case are done. Without one, any ended run that had the case.
 */
export interface LastAttempt {
  runId: string;
  ranAt: Date;
  /** The case had this content in the run. */
  contentKey: string;
  /** All trials of the case are done. */
  complete: boolean;
  passed: boolean;
  /** Kept findings of a trial: lowest and highest. */
  got: [number, number];
}

/** A stored trial of a run. */
export interface SavedTrial extends Pick<EvalTrialResult, 'trial' | 'status' | 'dropped' | 'error'> {
  caseId: string;
  findings: EvalTrialResult['findings'][number]['finding'][];
  durationMs: number | null;
  costUsd: number | null;
  costEstimated: boolean;
  costIncomplete: boolean;
}

export function toEvalCase(saved: SavedCase): EvalCase {
  return {
    id: saved.id,
    agent_id: saved.agentId,
    finding_id: saved.findingId,
    name: saved.name,
    input_diff: saved.inputDiff,
    input_meta: saved.inputMeta ?? { title: null, description: null },
    expected_output: saved.expectedOutput ?? [],
    notes: saved.notes,
  };
}

/** A case edited back to the content of its last result is not changed. */
export function isChanged(evalCase: EvalCase, attempt: LastAttempt): boolean {
  return contentKeyOf(evalCase) !== attempt.contentKey;
}

/** A row of the case list. No attempt = the case never took part in a run that ended. */
export function summarizeCase(saved: SavedCase, attempt?: LastAttempt): EvalCaseSummary {
  const evalCase = toEvalCase(saved);
  const mustFind = evalCase.expected_output.filter((e) => e.type === 'must_find');
  const labelled = mustFind[0] ?? evalCase.expected_output[0];
  const result = attempt?.complete ? attempt : null;

  let state: EvalCaseSummary['state'] = 'never_run';
  if (result) state = result.passed ? 'passed' : 'failed';
  else if (attempt) state = 'incomplete';

  return {
    id: evalCase.id,
    name: evalCase.name,
    severity: labelled?.severity ?? null,
    category: labelled?.category ?? null,
    expected: mustFind.length,
    is_empty: evalCase.expected_output.length === 0,
    got: result && result.got,
    state,
    changed: result !== null && isChanged(evalCase, result),
    last_run_id: attempt?.runId ?? null,
  };
}

/** The result of an older content does not count (AC-17). */
export function passedCases(cases: readonly EvalCaseSummary[]): number {
  return cases.filter((c) => c.state === 'passed' && !c.changed).length;
}

/**
 * Cases of a run with every trial, scored from the run's own copy of the cases.
 * @param trials trials per case, as launched
 * @param existing ids of the cases that were not deleted since
 */
export function caseResults(
  cases: readonly EvalCaseSnapshot[],
  trials: number,
  saved: readonly SavedTrial[],
  existing: ReadonlySet<string>,
): EvalCaseResult[] {
  const scored = scoreRun(
    cases,
    trials,
    saved.map((t) => ({ ...t, case_id: t.caseId })),
  ).cases;
  return cases.map((snapshot, i) => ({
    case: snapshot,
    exists: existing.has(snapshot.case_id),
    state: scored[i]!.state,
    passed_trials: scored[i]!.passed_trials,
    trials: saved
      .filter((t) => t.caseId === snapshot.case_id)
      .sort((a, b) => a.trial - b.trial)
      .map((t) => toTrialResult(snapshot.expected_output, t)),
  }));
}

function toTrialResult(expectations: readonly EvalExpectation[], saved: SavedTrial): EvalTrialResult {
  const score = saved.status === 'done' ? scoreTrial(expectations, saved.findings) : null;
  return {
    trial: saved.trial,
    status: saved.status,
    passed: score && score.passed,
    expectations: score ? score.expectations : [],
    findings: score
      ? saved.findings.map((finding, i) => ({ finding, match: score.matches[i]! }))
      : [],
    dropped: saved.dropped,
    error: saved.error,
    duration_ms: saved.durationMs,
    cost_usd: saved.costUsd,
    cost_estimated: saved.costUsd !== null && saved.costEstimated,
    cost_incomplete: saved.costIncomplete,
  };
}
