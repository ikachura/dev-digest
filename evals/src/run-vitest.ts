/**
 * Run one child `vitest` quietly, with a live spinner so a long model run visibly makes progress.
 * Full per-run trace is suppressed (EVAL_QUIET) and captured; the caller prints the outcome.
 */

import { execFileSync, spawn } from "node:child_process";
import { join } from "node:path";
import { DIM, RESET } from "./ansi.js";
import { EVALS_DIR } from "./artifacts/paths.js";

/** Started with this node, not through pnpm: no dependency check and no shell in between. */
export const VITEST = join(EVALS_DIR, "node_modules", "vitest", "vitest.mjs");
const FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

/** `--json` stays last: it would take a pattern after it as its file name.
 * Node ids of the matching cases, the same as in the records. No model calls. Throws if the list fails. */
export function listCases(vitestArgs: string[]): string[] {
  const out = execFileSync(process.execPath, [VITEST, "list", ...vitestArgs, "--json"], {
    cwd: EVALS_DIR,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
  const tests = JSON.parse(out.slice(out.indexOf("["))) as { name: string; file: string }[];
  return tests.map((t) => `${t.file} > ${t.name}`);
}

/** Run vitest once; resolves with the child's combined stdout+stderr (for crash diagnosis). */
export function runVitestOnce(label: string, vitestArgs: string[], extraEnv: Record<string, string> = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    let out = "";
    const child = spawn(process.execPath, [VITEST, "run", "--reporter=dot", ...vitestArgs], {
      cwd: EVALS_DIR,
      env: { ...process.env, EVAL_QUIET: "1", ...extraEnv },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("error", reject);

    let timer: ReturnType<typeof setInterval> | undefined;
    if (process.stdout.isTTY) {
      let f = 0;
      timer = setInterval(() => {
        const secs = Math.round((Date.now() - start) / 1000);
        process.stdout.write(`\r  ${label}  ${FRAMES[(f = (f + 1) % FRAMES.length)]} running… ${DIM}${secs}s${RESET}   `);
      }, 120);
    } else {
      process.stdout.write(`  ${label} running…\n`);
    }

    child.on("close", () => {
      if (timer) {
        clearInterval(timer);
        process.stdout.write("\r\x1b[K"); // clear the spinner line; caller prints the result
      }
      resolve(out);
    });
  });
}
