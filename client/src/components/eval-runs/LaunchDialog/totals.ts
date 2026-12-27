import type { EvalAgentView, EvalEstimate } from "@devdigest/shared";

/** One agent to run. */
export interface LaunchTarget {
  id: string;
  name: string;
  /** Number of its cases. */
  cases: number;
  estimate: EvalEstimate;
}

export interface LaunchTotals {
  cases: number;
  reviews: number;
  /** Sum over the agents with an estimate; null when none has one. */
  cost: number | null;
  estimated: boolean;
  /** Agents without an estimate: their cost is not in the sum. */
  withoutEstimate: number;
}

export const targetOf = ({ agent, cases, estimate }: EvalAgentView): LaunchTarget => ({
  id: agent.id,
  name: agent.name,
  cases: cases.length,
  estimate,
});

export function launchTotals(targets: readonly LaunchTarget[], trials: number): LaunchTotals {
  const cases = targets.reduce((sum, target) => sum + target.cases, 0);
  const costs = targets.flatMap(({ cases: own, estimate }) =>
    estimate.avg_trial_cost_usd === null ? [] : [estimate.avg_trial_cost_usd * own * trials],
  );
  return {
    cases,
    reviews: cases * trials,
    cost: costs.length > 0 ? costs.reduce((sum, cost) => sum + cost, 0) : null,
    estimated: targets.some(({ estimate }) => estimate.avg_trial_cost_usd !== null && estimate.estimated),
    withoutEstimate: targets.length - costs.length,
  };
}
