/**
 * Case types + the runners that turn a data array into vitest tests. This module owns the one
 * run → score → record → assert path, so case authors only write data.
 */

import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { expect, test } from "vitest";
import { settle, type Settled } from "../ci/policy.js";
import { DEFAULT_THRESHOLD, IS_CI } from "../config.js";
import { REPO_ROOT, RESULTS_DIR } from "../artifacts/paths.js";
import { agentTask, skillTask, workflowTask } from "../tasks.js";
import type { Result, RunOptions, Trace } from "../runtime/run-claude.js";
import { NoResultError } from "../runtime/no-result.js";
import { runChecks, type CodeCheck, type Row } from "../scoring/checks.js";
import { llmJudge, type Verdict } from "../scoring/llm-judge.js";
import { logRows, logTrace } from "../logging/log.js";
import { currentNodeId, record, SERIES, type Attempt } from "../records/record.js";
import { artifactVersion, casesSource, caseVersion, workflowVersion } from "../records/versions.js";

// --- Case shapes ------------------------------------------------------------

/** A case of a skill or an agent: what to ask, what code checks, what the judge decides. */
export interface QualityCase {
  name: string;
  prompt: string;
  /** All must pass. Prefer these: they are free and do not vary. */
  checks?: CodeCheck[];
  /** Yes/no statements about meaning, decided by the judge with a verbatim quote. */
  practices?: string[];
  /** Share of the practices that must pass (default 0.6). Does not apply to checks. */
  threshold?: number;
  maxTurns?: number;
  /** Can make a CI job red. Only after calibration on the CI models (evals/AGENTS.md). */
  blocking?: boolean;
}
export type SkillCase = QualityCase;
export type AgentCase = QualityCase;

/** A case over the trace of a real session. Reports only, never blocks. */
export type WorkflowCase = { name: string; prompt: string; maxTurns?: number } & (
  | { kind: "dispatch"; expectSubagent: string }
  | { kind: "activation"; skill: string; shouldActivate: boolean }
  // One session, several facts at once: cheaper than one session per fact.
  | { kind: "trace"; expectSubagents?: string[]; expectSkills?: string[]; expectFilesRead?: string[] }
);

// --- Scoring ------------------------------------------------------------------

export interface Deps {
  task: (prompt: string, artifact: string, opts?: RunOptions) => Promise<Result>;
  judge: (output: string, practices: string[]) => Promise<Verdict>;
}

export type Scored = Attempt & { result?: Result };

/** One run of a case: pass, fail, or no result. A failed check does not skip the judge. */
export async function runQualityCase(c: QualityCase, artifact: string, deps: Deps): Promise<Scored> {
  let result: Result | undefined;
  let rows: Row[] = [];
  try {
    result = await deps.task(c.prompt, artifact, { maxTurns: c.maxTurns });
    if (result.noResult) return { status: "no_result", reason: result.noResult, rows, result };
    rows = runChecks(c.checks ?? [], result.text);
    let judged = true;
    if (c.practices?.length) {
      const verdict = await deps.judge(result.text, c.practices);
      rows = [...rows, ...verdict.results.map((r) => ({ ...r, by: "judge" as const }))];
      judged = verdict.score >= (c.threshold ?? DEFAULT_THRESHOLD);
    }
    const checked = rows.every((r) => r.by !== "code" || r.passed);
    return { status: checked && judged ? "pass" : "fail", rows, result };
  } catch (err) {
    if (err instanceof NoResultError) return { status: "no_result", reason: err.message, rows, result };
    throw err;
  }
}

/** Repo-relative path; `.claude/skills` and `.claude/agents` are links to `.agents/`. */
const repoPath = (f: string) => relative(REPO_ROOT, resolve(REPO_ROOT, f)).replace(/^\.claude\/(skills|agents)\//, ".agents/$1/");

const wasRead = (t: Trace, file: string) => t.filesRead.some((f) => repoPath(f) === file);

/** Did a skill engage? Either an explicit Skill tool-call, or reading its SKILL.md. */
export const activated = (t: Trace, skill: string): boolean =>
  t.skillsInvoked.some((s) => s === skill || s.endsWith(`:${skill}`)) || wasRead(t, `.agents/skills/${skill}/SKILL.md`);

export function workflowRows(c: WorkflowCase, t: Trace): Row[] {
  const row = (practice: string, passed: boolean): Row => ({ practice, passed, evidence: "", by: "code" });
  if (c.kind === "dispatch") return [row(`calls the subagent ${c.expectSubagent}`, t.subagents.includes(c.expectSubagent))];
  if (c.kind === "activation") {
    return [row(`${c.shouldActivate ? "uses" : "does not use"} the skill ${c.skill}`, activated(t, c.skill) === c.shouldActivate)];
  }
  return [
    ...(c.expectFilesRead ?? []).map((f) => row(`reads ${f}`, wasRead(t, f))),
    ...(c.expectSubagents ?? []).map((s) => row(`calls the subagent ${s}`, t.subagents.includes(s))),
    ...(c.expectSkills ?? []).map((s) => row(`uses the skill ${s}`, activated(t, s))),
  ];
}

async function runWorkflowCase(c: WorkflowCase): Promise<Scored> {
  // Stop when the evidence is in. "Does not use" can only be decided at the end.
  const canStop = c.kind !== "activation" || c.shouldActivate;
  const result = await workflowTask(c.prompt, {
    maxTurns: c.maxTurns,
    stopWhen: canStop ? (t) => workflowRows(c, t).every((r) => r.passed) : undefined,
  });
  if (result.noResult) return { status: "no_result", reason: result.noResult, rows: [], result };
  const rows = workflowRows(c, result);
  return { status: rows.every((r) => r.passed) ? "pass" : "fail", rows, result };
}

// --- Validation at load -----------------------------------------------------------

export function assertQualityCases(cases: QualityCase[]): void {
  for (const c of cases) {
    const names = [...(c.checks ?? []).map((k) => k.name), ...(c.practices ?? [])];
    if (names.length === 0) throw new Error(`case "${c.name}" has no checks and no practices`);
    if (new Set(names).size !== names.length) throw new Error(`case "${c.name}" has two checks or practices with one name`);
  }
}

export function assertWorkflowCases(cases: WorkflowCase[]): void {
  for (const c of cases) {
    const files = c.kind === "trace" ? (c.expectFilesRead ?? []) : [];
    for (const f of files) if (!existsSync(join(REPO_ROOT, f))) throw new Error(`case "${c.name}" expects ${f}, which does not exist`);
  }
}

// --- Runners ----------------------------------------------------------------------

interface Plan {
  name: string;
  blocking: boolean;
  threshold?: number;
  caseVersion: (evalFile: string) => string;
  artifactVersion: () => string;
  run: () => Promise<Scored>;
}

/** One line per case for src/ci/run.ts, which decides the exit code and writes the summary. */
function writeVerdict(p: Plan, s: Settled<Scored>): void {
  mkdirSync(RESULTS_DIR, { recursive: true });
  const attempts = s.attempts.map((a) => ({ status: a.status, reason: a.reason, rows: a.rows, metrics: a.result?.metrics }));
  const line = { case: p.name, nodeid: currentNodeId(p.name), blocking: p.blocking, status: s.status, reason: s.reason, attempts };
  appendFileSync(join(RESULTS_DIR, `ci-${SERIES}.jsonl`), JSON.stringify(line) + "\n");
}

function defineCase(p: Plan): void {
  // Read when the file loads, like the code that will score the answer, and again after every run.
  const loaded = p.caseVersion(expect.getState().testPath ?? "");
  test(p.name, async () => {
    const runOnce = async (attempt: number): Promise<Scored> => {
      const before = p.artifactVersion();
      const scored = await p.run();
      if (scored.result) logTrace(p.name, scored.result);
      logRows(p.name, scored);
      record(p.name, {
        ...scored,
        attempt,
        threshold: p.threshold,
        artifactVersion: { before, after: p.artifactVersion() },
        caseVersion: { before: loaded, after: p.caseVersion(expect.getState().testPath ?? "") },
      });
      return scored;
    };

    let status: Settled<Scored>;
    if (IS_CI) {
      status = await settle(runOnce, { blocking: p.blocking });
      writeVerdict(p, status);
    } else {
      const only = await runOnce(1);
      status = { status: only.status, reason: only.reason, attempts: [only] };
    }

    if (status.status === "no_result") throw new Error(`no result: ${status.reason}`);
    const last = status.attempts[status.attempts.length - 1];
    const failed = last.rows.filter((r) => !r.passed).map((r) => `[${r.by}] ${r.practice}`);
    expect(status.status, `failed:\n${failed.join("\n")}`).toBe("pass");
  });
}

function runQualityCases(tier: "skill" | "agent", artifact: string, cases: QualityCase[], task: Deps["task"]): void {
  assertQualityCases(cases);
  for (const c of cases) {
    defineCase({
      name: c.name,
      blocking: c.blocking ?? false,
      threshold: c.practices?.length ? (c.threshold ?? DEFAULT_THRESHOLD) : undefined,
      caseVersion: (file) => caseVersion(c, casesSource(file)),
      artifactVersion: () => artifactVersion(tier, artifact),
      run: () => runQualityCase(c, artifact, { task, judge: llmJudge }),
    });
  }
}

export const runSkillCases = (skill: string, cases: SkillCase[]) => runQualityCases("skill", skill, cases, skillTask);
export const runAgentCases = (agent: string, cases: AgentCase[]) => runQualityCases("agent", agent, cases, agentTask);

export function runWorkflowCases(cases: WorkflowCase[]): void {
  assertWorkflowCases(cases);
  for (const c of cases) {
    const { name, prompt, maxTurns, ...expectations } = c;
    defineCase({
      name,
      blocking: false,
      caseVersion: (file) => caseVersion({ prompt, maxTurns, expect: expectations }, casesSource(file)),
      artifactVersion: () => workflowVersion(c.kind === "trace" ? c.expectFilesRead : []),
      run: () => runWorkflowCase(c),
    });
  }
}
