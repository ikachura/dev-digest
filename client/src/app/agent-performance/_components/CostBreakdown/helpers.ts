import type { AgentPerf } from "@devdigest/shared";

/** One entry of a cost list. `value` null = no known cost. */
export interface CostItem {
  key: string;
  label: string;
  value: number | null;
  estimated: boolean;
}

/** The agents with runs, then all deleted agents together. */
export function costByAgent({ agents, deleted_agents: deleted }: AgentPerf, deletedLabel: string): CostItem[] {
  const groups = [
    ...agents.filter((a) => a.runs > 0).map((a) => ({ key: a.agent_id, label: a.agent_name, group: a })),
    ...(deleted ? [{ key: "deleted", label: deletedLabel, group: deleted }] : []),
  ];
  return groups.map(({ key, label, group }) => ({
    key,
    label,
    value: group.total_cost_usd,
    estimated: group.estimated_cost_usd !== null,
  }));
}

/** By the provider and model saved with the runs. */
export function costByModel({ cost_by_model: models }: AgentPerf, unknownLabel: string): CostItem[] {
  return models.map((m) => ({
    key: JSON.stringify([m.provider, m.model]),
    label: m.model === null ? unknownLabel : [m.provider, m.model].filter(Boolean).join(" · "),
    value: m.total_cost_usd,
    estimated: m.estimated_cost_usd !== null,
  }));
}
