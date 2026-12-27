import { expect, it } from "vitest";
import type { EvalDashboard } from "@devdigest/shared";
import { agent } from "@/components/eval-runs/test-fixtures";
import { targetsOf } from "./helpers";

it("targetsOf takes only enabled agents with cases", () => {
  const estimate = { avg_trial_cost_usd: 0.001, estimated: true };
  const row = (id: string, enabled: boolean, cases_total: number): EvalDashboard["agents"][number] => ({
    agent: { ...agent, id, name: `Agent ${id}`, enabled },
    cases_total,
    estimate,
    latest_done: null,
    newest: null,
    recall: [],
  });
  const agents = [row("a", true, 2), row("b", false, 2), row("c", true, 0)];
  expect(targetsOf({ agents, runs: [], has_more: false })).toEqual([{ id: "a", name: "Agent a", cases: 2, estimate }]);
  expect(targetsOf(undefined)).toEqual([]);
});
