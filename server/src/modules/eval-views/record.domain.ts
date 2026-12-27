import type { EvalRun, EvalRunRecord } from '@devdigest/shared';

/** A saved run without its prompts, cases and findings. */
export interface SavedRun
  extends Pick<
    EvalRunRecord,
    'id' | 'kind' | 'status' | 'reason' | 'error' | 'provider' | 'model' | 'trials'
  > {
  agentId: string;
  agentName: string;
  ranAt: Date;
  finishedAt: Date | null;
  agentVersion: number;
  datasetVersion: number | null;
  scoringVersion: number;
  score: EvalRun | null;
}

/** Sums over the trials of one run. */
export interface TrialSums {
  total: number;
  finished: number;
  failed: number;
  dropped: number;
  /** Null when no trial has a known cost. */
  costUsd: number | null;
  costEstimated: boolean;
  withoutCost: number;
}

const NO_TRIALS: TrialSums = {
  total: 0,
  finished: 0,
  failed: 0,
  dropped: 0,
  costUsd: null,
  costEstimated: false,
  withoutCost: 0,
};

export function toRunRecord(run: SavedRun, sums: TrialSums = NO_TRIALS): EvalRunRecord {
  const scored = run.status === 'done' || run.status === 'partial';
  return {
    id: run.id,
    agent_id: run.agentId,
    agent_name: run.agentName,
    kind: run.kind,
    status: run.status,
    reason: run.reason,
    error: run.error,
    ran_at: run.ranAt.toISOString(),
    // The two times can come from different clocks (database and process).
    duration_ms: run.finishedAt && Math.max(0, run.finishedAt.getTime() - run.ranAt.getTime()),
    provider: run.provider,
    model: run.model,
    agent_version: run.agentVersion,
    dataset_version: run.datasetVersion,
    scoring_version: run.scoringVersion,
    trials: run.trials,
    trials_total: sums.total,
    trials_finished: sums.finished,
    trials_failed: sums.failed,
    dropped_citations: sums.dropped,
    cost_usd: sums.costUsd,
    cost_estimated: sums.costEstimated,
    trials_without_cost: sums.withoutCost,
    score: scored ? run.score : null,
  };
}
