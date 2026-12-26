/**
 * Pure statistics over persisted records — no model, no I/O beyond reading records.jsonl.
 * The math lives here and is unit-tested in stats.test.ts; repeat/delta/benchmark only assemble
 * their own output shapes on top of these primitives.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { RESULTS_DIR } from "../artifacts/paths.js";
import type { Status } from "../ci/policy.js";
import type { Metrics } from "../runtime/run-claude.js";
import type { Row } from "../scoring/checks.js";
import { FLAKY_LOW, FLAKY_HIGH, COST_REGRESSION_RATIO } from "../config.js";

const RECORDS = join(RESULTS_DIR, "records.jsonl");

export interface Stats {
  mean: number;
  stddev: number;
  min: number;
  max: number;
  n: number;
}

/** Sample standard deviation (n−1). Empty → all zeros with n=0; consumers decide by `n`. */
export function calcStats(values: number[]): Stats {
  const n = values.length;
  if (n === 0) return { mean: 0, stddev: 0, min: 0, max: 0, n: 0 };
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const stddev = n < 2 ? 0 : Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  return { mean, stddev, min, max, n };
}

export interface EvalRecord {
  schema: 2;
  series: string;
  run: number;
  attempt: number;
  recorded_at: string;
  git_sha: string;
  dirty: boolean;
  config: string;
  backend: string;
  models: { task: string; judge: string };
  artifact_version: string;
  artifact_version_after: string;
  case_version: string;
  case_version_after: string;
  nodeid: string;
  label: string;
  status: Status;
  reason?: string;
  score?: number;
  threshold?: number;
  practices: Row[];
  num_turns: number;
  hit_max_turns: boolean;
  metrics: Metrics;
  trace: { tools: string[]; subagents: string[]; skills: string[]; reads: string[] };
  output_file: string;
}

/** The records of one series. Older records have no `series` and are never mixed in. */
export function loadRecords(series: string): EvalRecord[] {
  if (!existsSync(RECORDS)) return [];
  return readFileSync(RECORDS, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as EvalRecord)
    .filter((r) => r.series === series);
}

export interface Series {
  passed: number;
  total: number;
  rate: number;
}

const series = (passed: number, total: number): Series => ({ passed, total, rate: total ? passed / total : 0 });

export interface NodeAggregate {
  nodeid: string;
  label: string;
  pass: Series;
  /** Runs without a result. They are in no rate. */
  noResult: { count: number; reasons: string[] };
  /** Per check or practice → pass series across the runs. */
  practices: Record<string, Series & { by: Row["by"] }>;
  models: { task: string; judge: string };
  backend: string;
  artifact_version: string;
  case_version: string;
  metrics: {
    durationMs: Stats;
    inputTokens: Stats;
    outputTokens: Stats;
    numTurns: Stats;
    toolCallCount: Stats;
  };
}

/** Aggregate a flat record list into per-nodeid stats. Pass a single config's records. */
export function aggregate(records: EvalRecord[]): Record<string, NodeAggregate> {
  const byNode = new Map<string, EvalRecord[]>();
  for (const r of records) byNode.set(r.nodeid, [...(byNode.get(r.nodeid) ?? []), r]);

  const out: Record<string, NodeAggregate> = {};
  for (const [nodeid, all] of byNode) {
    const rows = all.filter((r) => r.status !== "no_result");
    const none = all.filter((r) => r.status === "no_result");

    const counts = new Map<string, { passed: number; total: number; by: Row["by"] }>();
    for (const row of rows.flatMap((r) => r.practices)) {
      const c = counts.get(row.practice) ?? { passed: 0, total: 0, by: row.by };
      c.total++;
      if (row.passed) c.passed++;
      counts.set(row.practice, c);
    }

    const last = all[all.length - 1];
    const stat = (f: (r: EvalRecord) => number) => calcStats(rows.map(f));
    out[nodeid] = {
      nodeid,
      label: last.label,
      pass: series(rows.filter((r) => r.status === "pass").length, rows.length),
      noResult: { count: none.length, reasons: [...new Set(none.map((r) => r.reason ?? "unknown"))] },
      practices: Object.fromEntries([...counts].map(([text, c]) => [text, { ...series(c.passed, c.total), by: c.by }])),
      models: last.models,
      backend: last.backend,
      artifact_version: last.artifact_version,
      case_version: last.case_version,
      metrics: {
        durationMs: stat((r) => r.metrics.durationMs),
        inputTokens: stat((r) => r.metrics.inputTokens),
        outputTokens: stat((r) => r.metrics.outputTokens),
        numTurns: stat((r) => r.num_turns),
        toolCallCount: stat((r) => r.metrics.toolCallCount),
      },
    };
  }
  return out;
}

/** Split a record list by its `config` tag. */
export function byConfig(records: EvalRecord[]): Record<string, EvalRecord[]> {
  const out: Record<string, EvalRecord[]> = {};
  for (const r of records) (out[r.config] ??= []).push(r);
  return out;
}

export type Flag = "non_discriminating" | "always_failing" | "flaky" | "cost_regression" | "missing_data";

/**
 * Deterministic analyst flags for one candidate/baseline pair (a test or a practice). Empty
 * (n=0) and a measured zero are never conflated: n=0 → missing_data; n>0 rate 0 → always_failing.
 */
export function computeFlags(
  cand: Series | undefined,
  base: Series | undefined,
  opts: { candTokens?: number; baseTokens?: number } = {},
): Flag[] {
  const flags: Flag[] = [];
  const cn = cand?.total ?? 0;
  const bn = base?.total ?? 0;

  if (cn === 0 || bn === 0) flags.push("missing_data");

  const cr = cn ? cand!.rate : undefined;
  const br = bn ? base!.rate : undefined;
  if (cr !== undefined && br !== undefined) {
    if (cr === 1 && br === 1) flags.push("non_discriminating");
    if (cr === 0 && br === 0) flags.push("always_failing");
  }
  for (const r of [cr, br]) {
    if (r !== undefined && r > FLAKY_LOW && r < FLAKY_HIGH && !flags.includes("flaky")) flags.push("flaky");
  }
  const { candTokens, baseTokens } = opts;
  if (candTokens && baseTokens && candTokens > baseTokens * COST_REGRESSION_RATIO) flags.push("cost_regression");

  return flags;
}
