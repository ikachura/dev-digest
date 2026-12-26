import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { REPO_ROOT } from "../artifacts/paths.js";
import type { Result, Trace } from "../runtime/run-claude.js";
import { NoResultError } from "../runtime/no-result.js";
import { assertQualityCases, assertWorkflowCases, runQualityCase, workflowRows, type QualityCase, type WorkflowCase } from "./case.js";

const answer = (text: string, noResult?: string) => ({ text, noResult }) as Result;
const judgeWith = (...passed: boolean[]) =>
  vi.fn(async (_o: string, practices: string[]) => ({
    results: practices.map((practice, i) => ({ practice, passed: passed[i], evidence: "q" })),
    passed: passed.filter(Boolean).length,
    total: passed.length,
    score: passed.filter(Boolean).length / passed.length,
  }));
const base: QualityCase = { name: "c", prompt: "p", checks: [{ name: "says ok", test: "ok" }], practices: ["a", "b"], threshold: 0.5 };

describe("runQualityCase", () => {
  it.each([
    ["ok", [true, false], "pass"],
    ["ok", [false, false], "fail"],
    ["no", [true, true], "fail"],
    ["no", [false, false], "fail"],
  ])("answer %j with verdicts %j → %s, and the judge always runs", async (text, verdicts, status) => {
    const judge = judgeWith(...verdicts);
    const r = await runQualityCase(base, "x", { task: async () => answer(text), judge });
    expect(r.status).toBe(status);
    expect(judge).toHaveBeenCalledOnce();
    expect(r.rows.map((x) => [x.practice, x.by])).toEqual([["says ok", "code"], ["a", "judge"], ["b", "judge"]]);
  });

  it("does not call the judge without practices", async () => {
    const judge = judgeWith(true);
    const r = await runQualityCase({ ...base, practices: undefined }, "x", { task: async () => answer("ok"), judge });
    expect([r.status, judge.mock.calls.length]).toEqual(["pass", 0]);
  });

  it("has no result when the provider or the judge has none", async () => {
    const judge = judgeWith(true, true);
    expect(await runQualityCase(base, "x", { task: async () => answer("", "529"), judge })).toMatchObject({ status: "no_result", reason: "529", rows: [] });
    expect(judge).not.toHaveBeenCalled();
    const broken = async () => { throw new NoResultError("judge: invalid JSON"); };
    expect(await runQualityCase(base, "x", { task: async () => answer("ok"), judge: broken })).toMatchObject({ status: "no_result", reason: "judge: invalid JSON" });
  });
});

describe("workflowRows", () => {
  const trace = (o: Partial<Trace>): Trace => ({ subagents: [], filesRead: [], skillsInvoked: [], toolsUsed: [], ...o });
  const reads = (f: string) =>
    workflowRows({ kind: "trace", name: "n", prompt: "p", expectFilesRead: ["server/AGENTS.md"] }, trace({ filesRead: [f] }))[0].passed;

  it("counts only the exact file", () => {
    expect(reads(join(REPO_ROOT, "server/AGENTS.md"))).toBe(true);
    expect(reads("server/AGENTS.md")).toBe(true);
    expect(reads("x/server/AGENTS.md")).toBe(false);
    expect(reads("/elsewhere/server/AGENTS.md")).toBe(false);
  });

  it("sees a missed subagent and a skill used by reading it through the link", () => {
    const dispatch: WorkflowCase = { kind: "dispatch", name: "n", prompt: "p", expectSubagent: "a" };
    expect(workflowRows(dispatch, trace({ subagents: ["b"] }))[0].passed).toBe(false);
    const skill = (shouldActivate: boolean): WorkflowCase => ({ kind: "activation", name: "n", prompt: "p", skill: "zod", shouldActivate });
    const read = trace({ filesRead: [join(REPO_ROOT, ".claude/skills/zod/SKILL.md")] });
    expect([workflowRows(skill(true), read)[0].passed, workflowRows(skill(false), read)[0].passed]).toEqual([true, false]);
  });
});

describe("validation at load", () => {
  it("refuses an empty case, equal names and a missing expected file", () => {
    expect(() => assertQualityCases([{ name: "c", prompt: "p" }])).toThrow(/no checks/);
    expect(() => assertQualityCases([{ ...base, practices: ["says ok"] }])).toThrow(/one name/);
    expect(() => assertWorkflowCases([{ kind: "trace", name: "n", prompt: "p", expectFilesRead: ["server/none.md"] }])).toThrow(/does not exist/);
  });
});
