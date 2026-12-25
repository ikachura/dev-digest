import { describe, expect, it } from "vitest";
import type { AgentPerf } from "@devdigest/shared";
import { costByAgent, costByModel } from "./helpers";

const group = (cost: number | null, runs = 1) => ({ runs, total_cost_usd: cost, estimated_cost_usd: null });
const data = {
  agents: [
    { agent_id: "a1", agent_name: "Security", ...group(0.1) },
    { agent_id: "a2", agent_name: "Style", ...group(0.2) },
    { agent_id: "a3", agent_name: "Idle", ...group(null, 0) },
  ],
  deleted_agents: group(0.3),
  cost_by_model: [
    { provider: "openrouter", model: "gpt-x", ...group(0.6) },
    { provider: null, model: null, ...group(null) },
  ],
} as unknown as AgentPerf;

describe("cost lists", () => {
  it("hold every item, with deleted agents and the unknown model, and each adds up to the total", () => {
    const byAgent = costByAgent(data, "Deleted agents");
    const byModel = costByModel(data, "Unknown model");
    expect(byAgent.map((i) => i.label)).toEqual(["Security", "Style", "Deleted agents"]);
    expect(byModel.map((i) => [i.label, i.value])).toEqual([
      ["openrouter · gpt-x", 0.6],
      ["Unknown model", null],
    ]);
    for (const items of [byAgent, byModel]) {
      const sum = items.reduce((total, i) => total + (i.value ?? 0), 0);
      expect(Math.abs(sum - 0.6)).toBeLessThan(1e-9);
    }
  });
});
