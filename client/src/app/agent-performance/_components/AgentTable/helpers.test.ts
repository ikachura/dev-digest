import { describe, expect, it } from "vitest";
import type { AgentPerfRow } from "@devdigest/shared";
import { nextSort, sortAgents, type SortKey } from "./helpers";

const row = (agent_name: string, runs: number, cost: number | null, accepted: number, decisions: number) =>
  ({
    agent_name,
    runs,
    avg_cost_usd: cost,
    accepted,
    decisions,
    accept_rate: decisions ? accepted / decisions : null,
  }) as AgentPerfRow;

const ROWS = [
  row("few-high", 9, 0.5, 4, 4), // small sample: 4 decisions
  row("low", 3, 0.1, 1, 5), // 5 decisions: not small
  row("none", 0, null, 0, 0),
  row("high", 2, 0.3, 5, 5),
  row("b-tie", 7, 0.1, 3, 6),
  row("a-tie", 7, 0.1, 3, 6),
  row("few-low", 20, null, 0, 1),
];

const names = (key: SortKey, dir: "asc" | "desc") => sortAgents(ROWS, { key, dir }).map((r) => r.agent_name);

describe("sortAgents", () => {
  it("by accept rate: enough decisions, then a small sample, then none, in both directions", () => {
    expect(names("accept_rate", "desc")).toEqual(["high", "a-tie", "b-tie", "low", "few-high", "few-low", "none"]);
    expect(names("accept_rate", "asc")).toEqual(["low", "a-tie", "b-tie", "high", "few-low", "few-high", "none"]);
  });

  it("by runs: 0 is a value; ties go by name", () => {
    expect(names("runs", "desc")).toEqual(["few-low", "few-high", "a-tie", "b-tie", "low", "high", "none"]);
    expect(names("runs", "asc")).toEqual(["none", "high", "low", "a-tie", "b-tie", "few-high", "few-low"]);
  });

  it('by average cost: "—" last in both directions; equal values go by runs, then name', () => {
    expect(names("avg_cost_usd", "desc")).toEqual(["few-high", "high", "a-tie", "b-tie", "low", "few-low", "none"]);
    expect(names("avg_cost_usd", "asc")).toEqual(["a-tie", "b-tie", "low", "high", "few-high", "few-low", "none"]);
  });

  it("turns the sorted column around and starts another one from high to low", () => {
    const first = { key: "accept_rate", dir: "desc" } as const;
    expect(nextSort(first, "accept_rate")).toEqual({ key: "accept_rate", dir: "asc" });
    expect(nextSort({ key: "accept_rate", dir: "asc" }, "runs")).toEqual({ key: "runs", dir: "desc" });
  });
});
