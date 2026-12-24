import { describe, it, expect } from "vitest";
import type { BlastFileFacts, DownstreamImpact } from "@devdigest/shared";
import { cutLabel, layoutGraph, NODE_HEIGHT } from "./layout";

const caller = (file: string, line: number, name = file) => ({ file, line, name });
const group = (symbol: string, patch: Partial<DownstreamImpact> = {}): DownstreamImpact => ({
  symbol,
  callers: [],
  endpoints_affected: [],
  crons_affected: [],
  ...patch,
});

const GROUPS = [
  group("rateLimit", {
    callers: [caller("a.ts", 1), caller("b.ts", 2), caller("c.ts", 3)],
    endpoints_affected: ["GET /shared", "GET /b"],
  }),
  group("bucketKey", {
    callers: [caller("a.ts", 1), caller("job.ts", 8)],
    endpoints_affected: ["GET /shared"],
    crons_affected: ["0 3 * * *"],
  }),
];
const FACTS: BlastFileFacts[] = [
  { file: "a.ts", endpoints: ["GET /shared"], crons: [] },
  { file: "b.ts", endpoints: ["GET /shared", "GET /b"], crons: [] },
  { file: "job.ts", endpoints: [], crons: ["0 3 * * *"] },
  { file: "unrelated.ts", endpoints: ["GET /unrelated"], crons: [] },
];
const options = { maxCallers: 6, labelOf: (s: string) => `${s}()` };

describe("layoutGraph", () => {
  it("draws shared nodes once and links callers only to the facts of their file", () => {
    const { nodes, edges, hidden } = layoutGraph(GROUPS, FACTS, options);
    expect(nodes.filter((n) => n.label === "GET /shared")).toHaveLength(1);
    expect(nodes.filter((n) => n.label === "a.ts")).toHaveLength(1);
    expect(nodes.map((n) => n.label)).not.toContain("GET /unrelated");
    expect(nodes.find((n) => n.kind === "cron")?.label).toBe("0 3 * * *");
    expect(edges.map((e) => e.id).sort()).toEqual(
      [
        "symbol:rateLimit|caller:a.ts:1:a.ts",
        "symbol:rateLimit|caller:b.ts:2:b.ts",
        "symbol:rateLimit|caller:c.ts:3:c.ts",
        "symbol:bucketKey|caller:a.ts:1:a.ts",
        "symbol:bucketKey|caller:job.ts:8:job.ts",
        "caller:a.ts:1:a.ts|endpoint:GET /shared",
        "caller:b.ts:2:b.ts|endpoint:GET /shared",
        "caller:b.ts:2:b.ts|endpoint:GET /b",
        "caller:job.ts:8:job.ts|cron:0 3 * * *",
      ].sort(),
    );
    expect(hidden).toBe(false);
  });

  it("is deterministic, keeps nodes inside the canvas and never overlaps them", () => {
    // One caller with many endpoints: the right column is much taller than the left ones.
    const many = Array.from({ length: 12 }, (_, i) => `GET /r${i}`);
    const groups = [...GROUPS, group("hub", { callers: [caller("hub.ts", 1)], endpoints_affected: many })];
    const facts = [...FACTS, { file: "hub.ts", endpoints: many, crons: [] }];
    const layout = layoutGraph(groups, facts, options);
    expect(layoutGraph(groups, facts, options)).toEqual(layout);

    const columns = new Map<number, number[]>();
    for (const n of layout.nodes) {
      expect(n.x).toBeGreaterThanOrEqual(0);
      expect(n.y).toBeGreaterThanOrEqual(0);
      expect(n.x + n.width).toBeLessThanOrEqual(layout.width);
      expect(n.y + n.height).toBeLessThanOrEqual(layout.height);
      columns.set(n.x, [...(columns.get(n.x) ?? []), n.y]);
    }
    expect(columns.size).toBe(3);
    for (const tops of columns.values()) {
      tops.sort((a, b) => a - b);
      tops.slice(1).forEach((top, i) => expect(top - tops[i]!).toBeGreaterThanOrEqual(NODE_HEIGHT));
    }
  });

  it("reports what is not drawn: capped callers and facts without a drawn caller", () => {
    expect(layoutGraph(GROUPS, FACTS, { ...options, maxCallers: 1 }).hidden).toBe(true);
    const capped = [group("a", { callers: [caller("a.ts", 1)], callers_total: 25 })];
    expect(layoutGraph(capped, [], options).hidden).toBe(true);
    const orphan = [group("a", { callers: [caller("a.ts", 1)], endpoints_affected: ["GET /x"] })];
    expect(layoutGraph(orphan, [], options).hidden).toBe(true);
    expect(layoutGraph([], [], options)).toEqual({ nodes: [], edges: [], width: 0, height: 0, hidden: false });
  });
});

describe("cutLabel", () => {
  it("keeps short labels and cuts long ones in the middle", () => {
    expect(cutLabel("short", 5)).toBe("short");
    expect(cutLabel("GET /api/public/webhooks", 11)).toBe("GET /…hooks");
  });
});
