/**
 * Runs the evals of one CI job: `tsx src/ci/run.ts skills <name>`, `agents <name>` or `workflow`.
 * Full answers go to the job log only. They are text of a model, so GitHub must not read workflow
 * commands from them: they are printed between stop-commands markers.
 */

import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { EVALS_DIR, RESULTS_DIR } from "../artifacts/paths.js";
import { EVAL_JUDGE_MODEL, EVAL_MODEL } from "../config.js";
import { listCases, VITEST } from "../run-vitest.js";
import { NAME } from "./detect.js";
import { decide, renderSummary, type CaseVerdict, type Tier } from "./summary.js";

/** Minutes for the evals, a few below `timeout-minutes` of the job: a cancelled job writes no summary. */
export const JOB_MINUTES: Record<Tier, number> = { skills: 11, agents: 16, workflow: 26 };

/** The eval file of a job, or an error text. */
export function evalFile(tier: string, name: string | undefined): { file: string } | { error: string } {
  if (tier === "workflow") return { file: "workflow/review-workflow.eval.ts" };
  if (tier !== "skills" && tier !== "agents") return { error: "usage: run.ts <skills|agents|workflow> [name]" };
  if (!name || !NAME.test(name)) return { error: `the name must match ${NAME.source}` };
  const file = `${tier}/${name}/${name}.eval.ts`;
  return existsSync(join(EVALS_DIR, file)) ? { file } : { error: `${file} does not exist` };
}

/** Without a key nothing can run. Only the workflow tier may stay green. */
export function missingKey(tier: Tier): { exitCode: number; annotation: string } {
  const red = tier !== "workflow";
  return { exitCode: red ? 1 : 0, annotation: `::${red ? "error" : "warning"}::OPENROUTER_API_KEY is missing: the evals did not run` };
}

export function runGuarded(args: string[], env: Record<string, string>, out: NodeJS.WritableStream = process.stdout): Promise<void> {
  const token = randomBytes(16).toString("hex");
  out.write(`::stop-commands::${token}\n`);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: EVALS_DIR, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", (d) => out.write(d));
    child.stderr.on("data", (d) => out.write(d));
    child.on("error", reject);
    child.on("close", () => {
      out.write(`\n::${token}::\n`);
      resolve();
    });
  });
}

async function main(): Promise<number> {
  const [tier, name] = process.argv.slice(2);
  const target = evalFile(tier, name);
  if ("error" in target) {
    console.log(`::error::${target.error}`);
    return 1;
  }
  if (process.env.EVAL_BACKEND === "openrouter" && !process.env.OPENROUTER_API_KEY && process.env.CI) {
    const { exitCode, annotation } = missingKey(tier as Tier);
    console.log(annotation);
    return exitCode;
  }
  const series = randomUUID();
  const expected = listCases([target.file]);
  const deadline = Date.now() + JOB_MINUTES[tier as Tier] * 60_000;
  await runGuarded([VITEST, "run", target.file], { EVAL_CI: "1", EVAL_SERIES: series, EVAL_DEADLINE: String(deadline) });

  const lines = join(RESULTS_DIR, `ci-${series}.jsonl`);
  const verdicts = existsSync(lines) ? readFileSync(lines, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as CaseVerdict) : [];
  const { exitCode, annotations } = decide(tier as Tier, verdicts, expected);
  annotations.forEach((a) => console.log(a));
  const summary = renderSummary(name ? `${tier}/${name}` : tier, { task: EVAL_MODEL, judge: EVAL_JUDGE_MODEL }, verdicts);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  return exitCode;
}

if (process.argv[1]?.endsWith("ci/run.ts")) {
  main().then(
    (code) => process.exit(code),
    (e) => {
      console.error(e);
      process.exit(1);
    },
  );
}
