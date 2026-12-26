/**
 * Benchmark a skill's or agent's LIFT: N runs with the artifact (candidate) and N without it
 * (baseline: the raw model), compared per check and practice.
 *
 *   pnpm eval:benchmark skills/unit-testing -n 5
 *
 * Skills/agents only: a run without an artifact is meaningless for the workflow tier.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { YELLOW, RED, RESET } from "../ansi.js";
import { RESULTS_DIR } from "../artifacts/paths.js";
import { deltaLines } from "../delta.js";
import { gitInfo } from "../git.js";
import { resolveEvalPatterns, runSeries } from "../repeat.js";
import { listCases } from "../run-vitest.js";
import { renderMarkdown, shortId, type SeriesFile } from "./series.js";
import { aggregate, computeFlags, type Flag } from "./stats.js";

/** Analyst flags per case and per check: always failing, no difference, flaky, more tokens. */
export function flagLines(candidate: SeriesFile, baseline: SeriesFile): string[] {
  const out: string[] = [];
  const add = (where: string, flags: Flag[]) => flags.length && out.push(`\`${flags.join(", ")}\` — ${where}`);
  for (const id of Object.keys(candidate.tests)) {
    const c = candidate.tests[id];
    const b = baseline.tests[id];
    add(shortId(id), computeFlags(c?.pass, b?.pass, { candTokens: c?.metrics.outputTokens.mean, baseTokens: b?.metrics.outputTokens.mean }));
    for (const text of Object.keys(c.practices)) add(`${shortId(id)}: ${text}`, computeFlags(c.practices[text], b?.practices[text]));
  }
  return out;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  let times = 5;
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "-n" || argv[i] === "--times") times = Number(argv[++i]);
    else rest.push(argv[i]);
  }
  if (rest.length === 0 || !Number.isInteger(times) || times < 1) {
    console.error("usage: pnpm eval:benchmark <vitest pattern> [-n runs]");
    process.exit(1);
  }
  if (rest.some((a) => a.includes("workflow"))) {
    console.error("benchmark does not apply to the workflow tier. Use pnpm eval:repeat workflow.");
    process.exit(1);
  }

  const vitestArgs = resolveEvalPatterns(rest);
  const cases = listCases(vitestArgs);
  console.log(`\nBenchmark: ${vitestArgs.join(" ")}\n  ${cases.length} case(s) × ${times} runs × 2 configs\n`);

  const git = gitInfo();
  const files: SeriesFile[] = [];
  // One after another: the subscription has rate limits.
  for (const config of ["candidate", "baseline"]) {
    const { records, problem } = await runSeries(cases, vitestArgs, times, { EVAL_CONFIG: config }, config);
    if (problem) {
      console.error(`\n${RED}No report:${RESET} ${config}: ${problem}`);
      process.exit(1);
    }
    files.push({ label: config, recorded_at: new Date().toISOString(), git_sha: git.sha, dirty: git.dirty, times, vitestArgs, tests: aggregate(records) });
  }

  // baseline first: the delta reads "without → with"
  const [candidate, baseline] = files;
  console.log(`\n${deltaLines([baseline, candidate]).join("\n")}`);
  const flags = flagLines(candidate, baseline);
  if (flags.length) console.log(`\n${YELLOW}flags:${RESET}\n${flags.map((f) => `  ${f}`).join("\n")}`);

  const outDir = join(RESULTS_DIR, "benchmarks", new Date().toISOString().replace(/[:.]/g, "-"));
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "benchmark.json"), JSON.stringify({ candidate, baseline, flags }, null, 2));
  writeFileSync(
    join(outDir, "benchmark.md"),
    `# Benchmark — ${vitestArgs.join(" ")}\n\n${renderMarkdown([baseline, candidate])}\n## Flags\n\n${flags.map((f) => `- ${f}`).join("\n") || "none"}\n`,
  );
  console.log(`\n  full report: ${join(outDir, "benchmark.md")}`);
}

if (process.argv[1]?.endsWith("benchmark.ts")) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
