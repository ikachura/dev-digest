/**
 * Human-readable run output. `logTrace` shows what a session DID (the trace workflow evals
 * assert on); `logRows` shows every check and practice. Both no-op under EVAL_QUIET
 * so multi-run aggregation isn't drowned in per-run spam.
 */

import { RED, GREEN, YELLOW, DIM, RESET } from "../ansi.js";
import { IS_CI, QUIET } from "../config.js";
import type { Result } from "../runtime/run-claude.js";
import type { Row } from "../scoring/checks.js";

/**
 * Print what a session ACTUALLY did — tools, subagent(s), skills, files read, turns — plus a
 * short preview of its final text. The trace does not lie the way prose does.
 */
export function logTrace(label: string, result: Result): void {
  if (QUIET) return;
  const status = result.noResult
    ? `${YELLOW}no result${RESET}`
    : result.hitMaxTurns
      ? `${YELLOW}out of turns${RESET}`
      : `${GREEN}ok${RESET}`;
  console.log(`\n  trace: ${label} — ${status} (${result.numTurns} turns)`);
  console.log(`    tools:     ${result.toolsUsed.join(", ") || "(none)"}`);
  console.log(`    subagents: ${result.subagents.join(", ") || "(none)"}`);
  console.log(`    skills:    ${result.skillsInvoked.join(", ") || "(none)"}`);
  console.log(`    reads:     ${result.filesRead.join(", ") || "(none)"}`);
  const m = result.metrics;
  console.log(
    `    metrics:   ${result.numTurns} turns · ${m.durationMs}ms · ` +
      `${m.inputTokens}→${m.outputTokens} tok · ${m.toolCallCount} tool calls`,
  );
  if (IS_CI) {
    // The runner is thrown away after the job, so the log is the only place for the full answer.
    console.log(`    answer:\n${result.text}\n    end of answer`);
    return;
  }
  const preview = result.text.slice(0, 300).replace(/\n/g, " ");
  console.log(`    ${DIM}text: ${preview}${result.text.length > 300 ? "…" : ""}${RESET}`);
}

/** Print every check and practice with its verdict; the judge's come with the quote. */
export function logRows(label: string, a: { status: string; reason?: string; rows: Row[] }): void {
  if (QUIET) return;
  const col = a.status === "pass" ? GREEN : a.status === "fail" ? RED : YELLOW;
  console.log(`\n  result: ${label} — ${col}${a.status}${RESET}${a.reason ? ` (${a.reason})` : ""}`);
  for (const r of a.rows) {
    console.log(`    [${r.passed ? `${GREEN}PASS${RESET}` : `${RED}FAIL${RESET}`}] ${DIM}${r.by}${RESET} ${r.practice}`);
    if (r.evidence) console.log(`      ${DIM}evidence: ${r.evidence}${RESET}`);
  }
}
