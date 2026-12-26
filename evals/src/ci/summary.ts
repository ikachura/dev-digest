/** Turns the verdict lines of a CI run into annotations, a job summary and an exit code. */

import type { Status } from "./policy.js";
import type { Metrics } from "../runtime/run-claude.js";
import type { Row } from "../scoring/checks.js";

export interface CaseVerdict {
  case: string;
  nodeid: string;
  blocking: boolean;
  status: Status;
  reason?: string;
  attempts: { status: Status; reason?: string; rows: Row[]; metrics?: Metrics }[];
}

export type Tier = "skills" | "agents" | "workflow";

const MARK: Record<Status, string> = { pass: "✅ pass", fail: "❌ fail", no_result: "⚠️ no result" };

/** One line without control characters: a reason comes from a provider, not from us. */
const plain = (text: string, max = 200) => text.replace(/[\r\n%`|<>]+/g, " ").trim().slice(0, max);

/** Failed checks and practices of all runs, with how often. */
export const failedRows = (v: CaseVerdict): string[] => {
  const count = new Map<string, number>();
  for (const r of v.attempts.flatMap((a) => a.rows)) if (!r.passed) count.set(`[${r.by}] ${r.practice}`, (count.get(`[${r.by}] ${r.practice}`) ?? 0) + 1);
  return [...count].map(([text, n]) => `${text}${v.attempts.length > 1 ? ` (${n} of ${v.attempts.length} runs)` : ""}`);
};

/** The job is red only for a blocking case. The workflow tier never is, unless nothing ran at all. */
export function decide(tier: Tier, verdicts: CaseVerdict[], expected: string[]): { exitCode: number; annotations: string[] } {
  if (verdicts.length === 0) return { exitCode: 1, annotations: ["::error::no eval case ran: see the log"] };
  const annotations: string[] = [];
  let exitCode = 0;
  // A crash in the middle leaves no verdict, and nobody knows what the case would have said.
  for (const id of expected) {
    if (verdicts.some((v) => v.nodeid === id)) continue;
    if (tier !== "workflow") exitCode = 1;
    annotations.push(`::${tier === "workflow" ? "warning" : "error"}::${plain(id.split(" > ").at(-1)!)} — did not finish: see the log`);
  }
  for (const v of verdicts) {
    if (v.status === "pass") continue;
    const red = v.blocking && tier !== "workflow";
    if (red) exitCode = 1;
    const why = v.status === "no_result" ? `no result: ${plain(v.reason ?? "unknown")}` : `failed: ${plain(failedRows(v).join("; "), 600)}`;
    annotations.push(`::${red ? "error" : "warning"}::${plain(v.case)} — ${why}`);
  }
  return { exitCode, annotations };
}

/** No answers and no quotes of a judge: they stay in the log. */
export function renderSummary(title: string, models: { task: string; judge: string }, verdicts: CaseVerdict[]): string {
  const tokens = (key: "inputTokens" | "outputTokens") =>
    verdicts.flatMap((v) => v.attempts).reduce((sum, a) => sum + (a.metrics?.[key] ?? 0), 0);
  const lines = [
    `### Evals: ${title}`,
    "",
    `Model under test \`${models.task}\`, judge \`${models.judge}\`. Tokens of the model under test: ${tokens("inputTokens")} in, ${tokens("outputTokens")} out.`,
    "",
    "| Case | Can block | Runs | Result | Failed checks and practices |",
    "|---|---|---|---|---|",
  ];
  for (const v of verdicts) {
    const details = [...failedRows(v), ...(v.reason ? [`no result: ${v.reason}`] : [])].map((t) => `\`${plain(t)}\``);
    const runs = v.attempts.map((a) => MARK[a.status].split(" ").slice(1).join(" ")).join(", ");
    lines.push(`| ${plain(v.case)} | ${v.blocking ? "yes" : "no"} | ${runs} | ${MARK[v.status]} | ${details.join("<br>") || "—"} |`);
  }
  return lines.join("\n") + "\n";
}
