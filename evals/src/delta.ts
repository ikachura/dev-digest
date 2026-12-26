/**
 * Compare labeled `eval:repeat --label X` series: two for a before/after view, three or more as a
 * matrix. Shows every case, code check and judge practice.
 *
 *   pnpm eval:delta v1 v2
 *   pnpm eval:delta no-agent v1 v2 --md reports/part.md   # also write the table as Markdown
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GREEN, RED, DIM, YELLOW, RESET } from "./ansi.js";
import { RESULTS_DIR } from "./artifacts/paths.js";
import { comparisonWarnings, renderMarkdown, shortId, type SeriesFile } from "./records/series.js";
import type { Series, Stats } from "./records/stats.js";

function load(label: string): SeriesFile {
  const file = join(RESULTS_DIR, `repeat-${label}.json`);
  if (!existsSync(file)) {
    console.error(`No repeat run for '${label}'. Run: pnpm eval:repeat <pattern> -n <N> --label ${label}`);
    process.exit(1);
  }
  return JSON.parse(readFileSync(file, "utf8"));
}

const rate = (s?: Series) => (s && s.total ? Math.round(s.rate * 100) : null);
const fmt = (p: number | null) => (p === null ? "—" : `${p}%`);
const cut = (text: string) => (text.length > 90 ? `${text.slice(0, 87)}…` : text);

/** The comparison as lines of text; two series also get a delta column. */
export function deltaLines(files: SeriesFile[]): string[] {
  const width = Math.max(6, ...files.map((f) => f.label.length)) + 2;
  const row = (values: (Series | undefined)[], label: string) => {
    const rates = values.map(rate);
    let delta = "";
    if (files.length === 2) {
      const [a, b] = rates;
      const d = a !== null && b !== null ? b - a : null;
      const col = !d ? DIM : d > 0 ? GREEN : RED;
      delta = `  ${col}Δ ${(d === null ? "n/a" : d > 0 ? `+${d}` : String(d)).padStart(4)}${RESET}`;
    }
    return `${rates.map((r) => fmt(r).padStart(width)).join("")}${delta}  ${label}`;
  };
  const metric = (name: string, a?: Stats, b?: Stats) =>
    a && b ? [`      ${DIM}${name}: ${a.mean.toFixed(0)} -> ${b.mean.toFixed(0)}${RESET}`] : [];

  const out = files.map((f) => `${f.label}  sha ${f.git_sha}${f.dirty ? "-dirty" : ""}  (${f.times} runs)`);
  for (const w of comparisonWarnings(files)) out.push(`${YELLOW}warning: ${w}${RESET}`);
  for (const id of [...new Set(files.flatMap((f) => Object.keys(f.tests)))].sort()) {
    const own = files.map((f) => f.tests[id]);
    out.push("", files.map((f) => f.label.padStart(width)).join(""));
    out.push(row(own.map((n) => n?.pass), shortId(id)));
    const none = own.map((n) => n?.noResult.count ?? 0);
    if (none.some(Boolean)) out.push(`${none.map((n) => String(n).padStart(width)).join("")}  runs without a result`);
    for (const [text, by] of new Map(own.flatMap((n) => Object.entries(n?.practices ?? {}).map(([t, p]) => [t, p.by] as const)))) {
      out.push(row(own.map((n) => n?.practices[text]), `  [${by}] ${cut(text)}`));
    }
    if (files.length === 2) {
      const [a, b] = own.map((n) => n?.metrics);
      out.push(...metric("tok_out ", a?.outputTokens, b?.outputTokens), ...metric("turns   ", a?.numTurns, b?.numTurns), ...metric("duration", a?.durationMs, b?.durationMs));
    }
  }
  return out;
}

if (process.argv[1]?.endsWith("delta.ts")) {
  const args = process.argv.slice(2);
  const md = args.indexOf("--md");
  const target = md === -1 ? undefined : args.splice(md, 2)[1];
  if (args.length < 2 || (md !== -1 && !target)) {
    console.error("usage: pnpm eval:delta <label> <label> [more labels…] [--md file]");
    process.exit(1);
  }
  const files = args.map(load);
  console.log(deltaLines(files).join("\n"));
  if (target) {
    writeFileSync(target, renderMarkdown(files));
    console.log(`\nMarkdown -> ${target}`);
  }
}
