import { describe, expect, it } from "vitest";
import { deltaLines } from "../delta.js";
import { flagLines } from "./benchmark.js";
import { comparisonWarnings, renderMarkdown, seriesProblem, type SeriesFile } from "./series.js";
import { aggregate, type EvalRecord } from "./stats.js";

const ID = "/evals/a.eval.ts > skill:a > case one";
const rec = (o: Partial<EvalRecord> = {}): EvalRecord => ({
  schema: 2, series: "s1", run: 1, attempt: 1, recorded_at: "2026-12-27T01:00:00Z", git_sha: "abc", dirty: false, config: "candidate",
  backend: "subscription", models: { task: "haiku", judge: "sonnet" }, artifact_version: "v1", artifact_version_after: "v1", case_version: "c1", case_version_after: "c1",
  nodeid: ID, label: "case one", status: "pass", num_turns: 1, hit_max_turns: false, output_file: "x",
  practices: [
    { practice: "has a clock", passed: true, evidence: "", by: "code" },
    { practice: "explains why", passed: true, evidence: "q", by: "judge" },
  ],
  metrics: { durationMs: 1, inputTokens: 1, outputTokens: 1, toolCallCount: 0 },
  trace: { tools: [], subagents: [], skills: [], reads: [] },
  ...o,
});
const file = (label: string, records: EvalRecord[]): SeriesFile => ({
  label, recorded_at: "2026-12-27T01:00:00Z", git_sha: "abc", dirty: false, times: records.length, vitestArgs: [], tests: aggregate(records),
});

describe("aggregate", () => {
  it("keeps runs without a result out of every rate and counts them", () => {
    const failed = rec({ run: 2, status: "fail", practices: [{ practice: "has a clock", passed: false, evidence: "", by: "code" }] });
    const none = rec({ run: 3, status: "no_result", reason: "529", practices: [] });
    const a = aggregate([rec(), failed, none])[ID];
    expect(a.pass).toMatchObject({ passed: 1, total: 2 });
    expect(a.noResult).toEqual({ count: 1, reasons: ["529"] });
    expect(a.practices["has a clock"]).toMatchObject({ passed: 1, total: 2, by: "code" });
    expect(a.practices["explains why"]).toMatchObject({ passed: 1, total: 1, by: "judge" });
  });
});

describe("seriesProblem", () => {
  const two = [rec(), rec({ run: 2 })];
  it("accepts one record per case and run", () => expect(seriesProblem(two, [ID], 2)).toBeNull());
  it.each<[string, EvalRecord[], string[], RegExp]>([
    ["a crashed run", [rec()], [ID], /run 2 has 0 records/],
    ["a missing case", two, [ID, "other > case"], /has 0 records of "case"/],
    ["a doubled record", [...two, rec()], [ID], /run 1 has 2 records/],
    ["a changed artifact", [rec(), rec({ run: 2, artifact_version: "v2", artifact_version_after: "v2" })], [ID], /artifact/],
    ["an artifact changed during a run", [rec(), rec({ run: 2, artifact_version_after: "v2" })], [ID], /artifact/],
    ["a changed case", [rec(), rec({ run: 2, case_version: "c2", case_version_after: "c2" })], [ID], /the case/],
    ["a case changed during a run", [rec({ case_version_after: "c2" }), rec({ run: 2 })], [ID], /the case/],
    ["an unexpected case", [...two, rec({ nodeid: "x > y" })], [ID], /unexpected/],
    ["an empty pattern", [], [], /matches no case/],
  ])("refuses %s", (_n, records, cases, reason) => expect(seriesProblem(records, cases, 2)).toMatch(reason));
});

describe("comparison", () => {
  const a = file("v1", [rec()]);
  const b = file("v2", [rec({ artifact_version: "v2" })]);
  const text = (files: SeriesFile[]) => deltaLines(files).join("\n");

  it("shows a row for every check and practice in delta, matrix, Markdown and flags", () => {
    for (const out of [text([a, b]), text([a, b, a]), renderMarkdown([a, b]), flagLines(a, b).join("\n")]) {
      expect(out).toContain("has a clock");
      expect(out).toContain("explains why");
    }
    expect(renderMarkdown([a, b])).toContain("Decided by code: 1. Decided by the judge: 1.");
  });

  it("does not warn about another artifact, but about other models and cases", () => {
    expect(comparisonWarnings([a, b])).toEqual([]);
    const other = file("v3", [rec({ models: { task: "deepseek", judge: "sonnet" }, case_version: "c9" })]);
    for (const files of [[a, other], [a, b, other]]) {
      expect(text(files)).toMatch(/warning: .*different models .*deepseek/);
      expect(text(files)).toMatch(/warning: .*different case versions .*c9/);
      expect(renderMarkdown(files)).toContain("> Warning:");
    }
  });
});
