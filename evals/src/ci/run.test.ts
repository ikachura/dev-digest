import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "../artifacts/paths.js";
import { evalFile, JOB_MINUTES, missingKey, runGuarded } from "./run.js";
import { decide, renderSummary, type CaseVerdict } from "./summary.js";

const row = (practice: string, passed: boolean) => ({ practice, passed, evidence: "SECRET QUOTE", by: "code" as const });
const verdict = (o: Partial<CaseVerdict>): CaseVerdict => ({
  case: "case one", nodeid: "f > case one", blocking: true, status: "pass",
  attempts: [{ status: "pass", rows: [row("clock", true)], metrics: { durationMs: 1, inputTokens: 10, outputTokens: 5, toolCallCount: 0 } }],
  ...o,
});
const failed = verdict({ status: "fail", attempts: [{ status: "fail", rows: [row("clock", false)] }, { status: "fail", rows: [row("clock", false), row("covers", false)] }] });
const none = verdict({ status: "no_result", reason: "402\n::error::x", attempts: [{ status: "no_result", rows: [] }, { status: "no_result", rows: [] }] });

describe("decide", () => {
  it.each<[string, "skills" | "agents" | "workflow", CaseVerdict[], number, RegExp]>([
    ["a blocking failure is red and names the checks", "skills", [failed], 1, /^::error::case one — failed: .*clock \(2 of 2 runs\); .*covers \(1 of 2 runs\)$/],
    ["a non-blocking failure is a warning", "skills", [{ ...failed, blocking: false }], 0, /^::warning::/],
    ["a blocking case without a result is red with the reason", "agents", [none], 1, /^::error::case one — no result: 402 ::error::x$/],
    ["a non-blocking case without a result is a warning", "agents", [{ ...none, blocking: false }], 0, /^::warning::.*no result/],
    ["the workflow is never red for a case", "workflow", [failed, none], 0, /^::warning::/],
    ["nothing ran", "workflow", [], 1, /no eval case ran/],
  ])("%s", (_n, tier, verdicts, code, text) => {
    const d = decide(tier, verdicts, []);
    expect(d.exitCode).toBe(code);
    expect(d.annotations[0]).toMatch(text);
  });

  it("is green and silent when everything passes", () => expect(decide("skills", [verdict({})], ["f > case one"])).toEqual({ exitCode: 0, annotations: [] }));
});

it("a case without a verdict is red, in the workflow a warning", () => {
  const expected = ["f > case one", "f > case two"];
  expect(decide("agents", [verdict({})], expected)).toEqual({ exitCode: 1, annotations: ["::error::case two — did not finish: see the log"] });
  expect(decide("workflow", [verdict({})], expected)).toMatchObject({ exitCode: 0, annotations: [expect.stringMatching(/^::warning::case two/)] });
});

it("ends before the time limit of its job in evals.yml", () => {
  const yml = readFileSync(join(REPO_ROOT, ".github/workflows/evals.yml"), "utf8");
  for (const [tier, minutes] of Object.entries(JOB_MINUTES)) {
    const limit = Number(yml.split(`\n  ${tier}:\n`)[1].match(/timeout-minutes: (\d+)/)![1]);
    expect(limit - minutes).toBeGreaterThanOrEqual(3);
  }
});

it("the summary has every run, failed checks, models and tokens, but no answer or quote", () => {
  const s = renderSummary("skills/x", { task: "m1", judge: "m2" }, [verdict({}), failed, none]);
  for (const part of ["m1", "m2", "10 in, 5 out", "fail, fail", "clock (2 of 2 runs)", "no result"]) expect(s).toContain(part);
  expect(s).not.toContain("SECRET QUOTE");
  expect(s.split("\n").every((l) => !l.startsWith("::"))).toBe(true);
});

it("a missing key is red for skills and agents and a warning for the workflow", () => {
  expect(missingKey("skills")).toMatchObject({ exitCode: 1, annotation: expect.stringMatching(/^::error::OPENROUTER_API_KEY/) });
  expect(missingKey("agents").exitCode).toBe(1);
  expect(missingKey("workflow")).toMatchObject({ exitCode: 0, annotation: expect.stringMatching(/^::warning::OPENROUTER_API_KEY/) });
});

it("accepts only names of existing evals", () => {
  expect(evalFile("skills", "unit-testing")).toEqual({ file: "skills/unit-testing/unit-testing.eval.ts" });
  for (const [tier, name] of [["skills", "../x"], ["skills", undefined], ["agents", "none"], ["other", "x"]] as const) {
    expect(evalFile(tier, name)).toHaveProperty("error");
  }
});

it("prints output of the evals where GitHub does not read commands", async () => {
  let out = "";
  const sink = new Writable({ write: (d, _e, cb) => { out += d; cb(); } });
  await runGuarded(["-e", "console.log('::error::from a model')"], {}, sink);
  const m = out.match(/^::stop-commands::([0-9a-f]{32})\n([^]*)\n::\1::\n$/);
  expect(m?.[2]).toContain("::error::from a model");
});
