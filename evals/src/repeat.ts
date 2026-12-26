/**
 * Run the same eval pattern N times to measure stability (one green run proves little). Vitest flags
 * (-t, path patterns) pass through; only -n/--times and --label are consumed here.
 *
 *   pnpm eval:repeat skills/onion-architecture -n 5 --label v1
 *
 * --label saves the aggregate to results/repeat-<label>.json for `pnpm eval:delta v1 v2`. A series
 * with a missing run, or whose artifact or cases changed meanwhile, is not saved.
 */

import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GREEN, RED, DIM, YELLOW, RESET, rateColor } from "./ansi.js";
import { gitInfo } from "./git.js";
import { listCases, runVitestOnce } from "./run-vitest.js";
import { RESULTS_DIR } from "./artifacts/paths.js";
import { seriesProblem, shortId, type SeriesFile } from "./records/series.js";
import { aggregate, loadRecords, type NodeAggregate, type Stats } from "./records/stats.js";

const MAX_TIMES = 5;

/**
 * vitest treats a path pattern as a SUBSTRING filter, so `agents/architecture-reviewer` would also
 * match `agents/architecture-reviewer-lite/...`. A directory becomes the exact eval files inside it.
 */
export function resolveEvalPatterns(args: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("-")) {
      out.push(a);
      if (a === "-t" || a === "--testNamePattern") out.push(args[++i]);
    } else if (existsSync(a) && statSync(a).isDirectory()) {
      const evals = readdirSync(a).filter((f) => f.endsWith(".eval.ts"));
      out.push(...(evals.length ? evals.map((f) => join(a, f)) : [a]));
    } else out.push(a);
  }
  return out;
}

const pct = (rate: number) => `${Math.round(rate * 100)}%`;
const statLine = (label: string, s: Stats) =>
  `      ${label}: ${s.mean.toFixed(0)} ± ${s.stddev.toFixed(0)} [${s.min}–${s.max}]`;

export function printTest(agg: NodeAggregate): void {
  console.log(`\n  ${rateColor(agg.pass.rate)}${agg.pass.passed}/${agg.pass.total} ${pct(agg.pass.rate)}${RESET}  ${shortId(agg.nodeid)}`);
  if (agg.noResult.count) console.log(`      ${YELLOW}${agg.noResult.count} without a result${RESET}  ${agg.noResult.reasons.join("; ")}`);
  for (const [text, s] of Object.entries(agg.practices)) {
    console.log(`      ${rateColor(s.rate)}${s.passed}/${s.total} ${pct(s.rate).padStart(4)}${RESET}  ${DIM}[${s.by}]${RESET} ${text}`);
  }
  console.log(statLine("turns   ", agg.metrics.numTurns));
  console.log(statLine("duration", agg.metrics.durationMs));
  console.log(statLine("tok_out ", agg.metrics.outputTokens));
}

/** Run one configuration N times under one series id and return its records and its problem, if any. */
export async function runSeries(cases: string[], vitestArgs: string[], times: number, env: Record<string, string> = {}, name = "run") {
  const series = randomUUID();
  for (let i = 1; i <= times; i++) {
    const label = `${name} ${i}/${times}`;
    const captured = await runVitestOnce(label, vitestArgs, { ...env, EVAL_SERIES: series, EVAL_RUN: String(i) });
    const fresh = loadRecords(series).filter((r) => r.run === i);
    if (fresh.length < cases.length) {
      console.log(`  ${label}  ${RED}${fresh.length} of ${cases.length} records — run crashed${RESET}`);
      console.log(captured.split("\n").slice(-12).join("\n"));
      break; // the series cannot be saved any more: do not pay for the rest
    }
    const passed = fresh.filter((r) => r.status === "pass").length;
    const none = fresh.filter((r) => r.status === "no_result").length;
    const mark = passed === fresh.length ? `${GREEN}✓${RESET}` : `${RED}✗${RESET}`;
    console.log(`  ${label}  ${mark} ${passed}/${fresh.length} cases${none ? `  ${YELLOW}${none} without a result${RESET}` : ""}`);
  }
  const records = loadRecords(series);
  return { records, problem: seriesProblem(records, cases, times) };
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  let times = MAX_TIMES;
  let label: string | undefined;
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-n" || a === "--times") times = Number(argv[++i]);
    else if (a === "--label") label = argv[++i];
    else rest.push(a);
  }
  if (rest.length === 0 || !Number.isInteger(times) || times < 1 || (label && !/^[\w.-]+$/.test(label))) {
    console.error("usage: pnpm eval:repeat <vitest pattern> [-n times<=5] [-t testNamePattern] [--label name]");
    process.exit(1);
  }
  times = Math.min(times, MAX_TIMES);
  const vitestArgs = resolveEvalPatterns(rest);
  const cases = listCases(vitestArgs);
  console.log(`\nRepeat: ${vitestArgs.join(" ")}\n  ${cases.length} case(s) × ${times} runs  (full answers in results/outputs/)\n`);

  const git = gitInfo();
  const { records, problem } = await runSeries(cases, vitestArgs, times);
  const tests = aggregate(records);
  console.log(`\n${"=".repeat(60)}\nRepeat summary (${times} runs)\n${"=".repeat(60)}`);
  for (const id of Object.keys(tests).sort()) printTest(tests[id]);

  if (problem) {
    console.error(`\n${RED}Not a valid series${label ? `, '${label}' is not saved` : ""}:${RESET} ${problem}`);
    process.exit(1);
  }
  if (label) {
    const file: SeriesFile = { label, recorded_at: new Date().toISOString(), git_sha: git.sha, dirty: git.dirty, times, vitestArgs, tests };
    writeFileSync(join(RESULTS_DIR, `repeat-${label}.json`), JSON.stringify(file, null, 2));
    console.log(`\n${GREEN}Saved as '${label}'${RESET}. Compare with: pnpm eval:delta <label> ${label}`);
  }
}

if (process.argv[1]?.endsWith("repeat.ts")) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
