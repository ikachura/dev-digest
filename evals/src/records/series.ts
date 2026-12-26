/**
 * A series is N runs of the same cases under one label. This module decides whether a series may be
 * saved, whether two series may be compared, and renders the comparison as Markdown for a report.
 */

import type { EvalRecord, NodeAggregate, Series } from "./stats.js";

export interface SeriesFile {
  label: string;
  recorded_at: string;
  git_sha: string;
  dirty: boolean;
  times: number;
  vitestArgs: string[];
  tests: Record<string, NodeAggregate>;
}

export const shortId = (nodeid: string) => nodeid.split(" > ").slice(-1)[0];

/** Why a series must not be saved, or null. `cases` are the node ids that `vitest list` gave. */
export function seriesProblem(records: EvalRecord[], cases: string[], times: number): string | null {
  if (cases.length === 0) return "the pattern matches no case";
  for (const id of cases) {
    const own = records.filter((r) => r.nodeid === id);
    for (let run = 1; run <= times; run++) {
      const n = own.filter((r) => r.run === run).length;
      if (n !== 1) return `run ${run} has ${n} records of "${shortId(id)}" instead of 1 (a crashed run?)`;
    }
    const distinct = (f: (r: EvalRecord) => string[]) => new Set(own.flatMap(f)).size;
    if (distinct((r) => [r.artifact_version, r.artifact_version_after]) > 1)
      return `the artifact of "${shortId(id)}" changed during the series`;
    if (distinct((r) => [r.case_version, r.case_version_after]) > 1) return `the case "${shortId(id)}" or a check changed during the series`;
  }
  const extra = records.find((r) => !cases.includes(r.nodeid));
  return extra ? `unexpected record of "${shortId(extra.nodeid)}"` : null;
}

/** Differences that make two or more series hard to compare. A different artifact is the point, not a warning. */
export function comparisonWarnings(files: SeriesFile[]): string[] {
  const out: string[] = [];
  for (const id of new Set(files.flatMap((f) => Object.keys(f.tests)))) {
    const present = files.filter((f) => f.tests[id]);
    const name = shortId(id);
    const missing = files.filter((f) => !f.tests[id]);
    if (missing.length) out.push(`"${name}" is missing in ${missing.map((f) => f.label).join(", ")}`);
    const differ = (what: string, value: (a: NodeAggregate) => string) => {
      const values = present.map((f) => `${f.label}: ${value(f.tests[id])}`);
      if (new Set(present.map((f) => value(f.tests[id]))).size > 1) out.push(`"${name}": different ${what} (${values.join("; ")})`);
    };
    differ("models", (a) => `${a.models.task} / judge ${a.models.judge} on ${a.backend}`);
    differ("case versions", (a) => a.case_version);
  }
  return out;
}

const cell = (s?: Series) => (s && s.total ? `${s.passed}/${s.total} (${Math.round(s.rate * 100)}%)` : "—");

/** One table for any number of series: cases, checks, practices, models, versions, runs without a result. */
export function renderMarkdown(files: SeriesFile[]): string {
  const row = (cells: string[]) => `| ${cells.map((c) => c.replace(/\|/g, "\\|")).join(" | ")} |`;
  const head = (first: string[]) => [row([...first, ...files.map((f) => f.label)]), row([...first, ...files].map(() => "---"))];
  const lines = [...head(["Series"])];
  const meta = (name: string, f: (s: SeriesFile) => string) => lines.push(row([name, ...files.map(f)]));
  const nodes = (f: SeriesFile) => Object.values(f.tests);
  const uniq = (values: string[]) => [...new Set(values)].map((v) => `\`${v}\``).join(", ");
  meta("Model under test", (f) => uniq(nodes(f).map((n) => n.models.task)));
  meta("Judge", (f) => (nodes(f).some((n) => Object.values(n.practices).some((p) => p.by === "judge")) ? uniq(nodes(f).map((n) => n.models.judge)) : "not used"));
  meta("Backend", (f) => uniq(nodes(f).map((n) => n.backend)));
  meta("Commit", (f) => `\`${f.git_sha}\`${f.dirty ? " + local changes" : ""}`);
  meta("Runs", (f) => String(f.times));
  meta("Recorded", (f) => f.recorded_at.slice(0, 16).replace("T", " ") + " UTC");

  const all = { code: new Set<string>(), judge: new Set<string>() };
  for (const id of [...new Set(files.flatMap((f) => Object.keys(f.tests)))].sort()) {
    const own = files.map((f) => f.tests[id]);
    lines.push("", `**${shortId(id)}**`, "", ...head(["Check", "Decided by"]));
    lines.push(row(["**whole case**", "", ...own.map((n) => cell(n?.pass))]));
    const texts = new Map(own.flatMap((n) => Object.entries(n?.practices ?? {}).map(([t, p]) => [t, p.by] as const)));
    for (const [text, by] of texts) {
      all[by].add(`${id} ${text}`);
      lines.push(row([text, by, ...own.map((n) => cell(n?.practices[text]))]));
    }
    lines.push(row(["runs without a result", "", ...own.map((n) => (n ? [n.noResult.count, ...n.noResult.reasons].join(" ") : "—"))]));
    lines.push(row(["artifact version", "", ...own.map((n) => (n ? `\`${n.artifact_version}\`` : "—"))]));
    lines.push(row(["case version", "", ...own.map((n) => (n ? `\`${n.case_version}\`` : "—"))]));
  }
  lines.push("", `Decided by code: ${all.code.size}. Decided by the judge: ${all.judge.size}.`);
  const warnings = comparisonWarnings(files);
  if (warnings.length) lines.push("", ...warnings.map((w) => `> Warning: ${w}`));
  return lines.join("\n") + "\n";
}
