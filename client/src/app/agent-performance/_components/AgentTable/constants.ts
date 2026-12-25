import type { SortKey, SortState } from "./helpers";

export const INITIAL_SORT: SortState = { key: "accept_rate", dir: "desc" };

/** The columns in table order; `sort` marks the sortable ones. */
export const COLUMNS: { label: "agent" | "runs" | "avgCost" | "avgDuration" | "acceptRate" | "lastRun"; sort?: SortKey }[] = [
  { label: "agent" },
  { label: "runs", sort: "runs" },
  { label: "avgCost", sort: "avg_cost_usd" },
  { label: "avgDuration" },
  { label: "acceptRate", sort: "accept_rate" },
  { label: "lastRun" },
];

/** Row key of the "Deleted agents" row; agent ids are uuids, so it cannot clash. */
export const DELETED_KEY = "deleted";
