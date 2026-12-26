/**
 * Persist one eval run. Every run — passed, failed or without a result — leaves a durable record:
 * the rows with their evidence, metrics, the trace, git provenance, models and versions. The full
 * answer is written alongside so it can be re-read later.
 *
 * `results/` is gitignored and append-only — deleting it is always safe.
 */

import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import type { Status } from "../ci/policy.js";
import { EVAL_BACKEND, EVAL_CONFIG, EVAL_JUDGE_MODEL, EVAL_MODEL } from "../config.js";
import { RESULTS_DIR } from "../artifacts/paths.js";
import { gitInfo } from "../git.js";
import type { Metrics, Result } from "../runtime/run-claude.js";
import type { Row } from "../scoring/checks.js";

const RECORDS = join(RESULTS_DIR, "records.jsonl");

/** All child runs of one repeat/benchmark share the series; a plain vitest run is its own series. */
export const SERIES = process.env.EVAL_SERIES ?? randomUUID();
const RUN = Number(process.env.EVAL_RUN ?? "1");
const { sha: GIT_SHA, dirty: DIRTY } = gitInfo();

const slugify = (s: string): string =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "case";

export interface Attempt {
  status: Status;
  reason?: string;
  rows: Row[];
  metrics?: Metrics;
}

export interface RecordData extends Attempt {
  attempt: number;
  result?: Result;
  threshold?: number;
  /** Read before the run and again now: a difference means the artifact changed meanwhile. */
  artifactVersion: { before: string; after: string };
  caseVersion: { before: string; after: string };
}

export const currentNodeId = (label: string): string => {
  const state = expect.getState();
  return `${state.testPath ?? "?"} > ${state.currentTestName ?? label}`;
};

export function record(label: string, data: RecordData): void {
  const { result } = data;
  const outputFile = join("outputs", SERIES, `${RUN}-${data.attempt}-${EVAL_CONFIG}-${slugify(label)}.md`);
  mkdirSync(join(RESULTS_DIR, "outputs", SERIES), { recursive: true });
  writeFileSync(join(RESULTS_DIR, outputFile), result?.text ?? "");

  const judged = data.rows.filter((r) => r.by === "judge");
  const row = {
    schema: 2,
    series: SERIES,
    run: RUN,
    attempt: data.attempt,
    recorded_at: new Date().toISOString(),
    git_sha: GIT_SHA,
    dirty: DIRTY,
    config: EVAL_CONFIG,
    backend: EVAL_BACKEND,
    models: { task: EVAL_MODEL, judge: EVAL_JUDGE_MODEL },
    artifact_version: data.artifactVersion.before,
    artifact_version_after: data.artifactVersion.after,
    case_version: data.caseVersion.before,
    case_version_after: data.caseVersion.after,
    nodeid: currentNodeId(label),
    label,
    status: data.status,
    reason: data.reason,
    score: judged.length ? judged.filter((r) => r.passed).length / judged.length : undefined,
    threshold: data.threshold,
    practices: data.rows,
    num_turns: result?.numTurns ?? 0,
    hit_max_turns: result?.hitMaxTurns ?? false,
    metrics: result?.metrics ?? { durationMs: 0, inputTokens: 0, outputTokens: 0, toolCallCount: 0 },
    trace: {
      tools: result?.toolsUsed ?? [],
      subagents: result?.subagents ?? [],
      skills: result?.skillsInvoked ?? [],
      reads: result?.filesRead ?? [],
    },
    output_file: outputFile,
  };
  appendFileSync(RECORDS, JSON.stringify(row) + "\n");
}
