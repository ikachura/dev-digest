import type { AgentPerfRow } from "@devdigest/shared";
import { SMALL_SAMPLE_MIN } from "@/components/agent-metrics/constants";

export type SortKey = "runs" | "avg_cost_usd" | "accept_rate";
export type SortState = { key: SortKey; dir: "asc" | "desc" };

/** Lower groups come first in BOTH directions. By accept rate: enough decisions,
    then a small sample, then none; otherwise rows with "—" come last. */
function groupOf(row: AgentPerfRow, key: SortKey): number {
  if (key !== "accept_rate") return row[key] === null ? 1 : 0;
  if (row.decisions >= SMALL_SAMPLE_MIN) return 0;
  return row.decisions > 0 ? 1 : 2;
}

/** A sorted copy. Equal values: more runs first, then by name. */
export function sortAgents(rows: AgentPerfRow[], { key, dir }: SortState): AgentPerfRow[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort(
    (a, b) =>
      groupOf(a, key) - groupOf(b, key) ||
      sign * ((a[key] ?? 0) - (b[key] ?? 0)) ||
      b.runs - a.runs ||
      a.agent_name.localeCompare(b.agent_name),
  );
}

/** A click on the sorted column turns it around; another column starts from high to low. */
export function nextSort(current: SortState, key: SortKey): SortState {
  return { key, dir: current.key === key && current.dir === "desc" ? "asc" : "desc" };
}
