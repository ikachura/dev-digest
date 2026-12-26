import type { AgentRunEstimate } from "@devdigest/shared";

export interface EstimateSummary {
  /** Agents run in parallel, so the slowest one decides. Null when no time is known. */
  durationMs: number | null;
  /** Sum of the known costs; null when none is known. */
  costUsd: number | null;
  /** The sum has an estimated part. */
  estimated: boolean;
  /** Chosen agents without an average time or without an average cost. */
  missing: number;
}

/** Expected time and cost of the chosen agents together. */
export function summarizeEstimates(
  chosen: readonly string[],
  estimates: readonly AgentRunEstimate[] | undefined,
): EstimateSummary {
  const known = (estimates ?? []).filter((e) => chosen.includes(e.agent_id));
  const times = known.flatMap((e) => e.avg_duration_ms ?? []);
  const priced = known.filter((e) => e.avg_cost_usd != null);
  const complete = priced.filter((e) => e.avg_duration_ms != null);
  return {
    durationMs: times.length > 0 ? Math.max(...times) : null,
    costUsd: priced.length > 0 ? priced.reduce((sum, e) => sum + (e.avg_cost_usd ?? 0), 0) : null,
    estimated: priced.some((e) => e.cost_estimated),
    missing: chosen.length - complete.length,
  };
}
