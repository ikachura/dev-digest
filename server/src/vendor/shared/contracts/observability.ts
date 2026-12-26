import { z } from 'zod';
import { Severity } from './findings.js';
import { FindingRecord } from './review-api.js';

/**
 * A5 — Observability / Multi-agent contracts (L07).
 *
 * These are NEW contracts (A5 owns this file; the barrel re-exports it). They
 * sit alongside A2's `review-api.ts`:
 *   - MultiAgentRun        the response of GET /multi-agent-runs/:id
 *   - AgentColumn          one agent run in it
 *   - FindingGroup / FindingGroupTake  what each agent said about one place
 *   - LatestMultiAgentRun  the id of the most recently started one
 *   - AgentRunEstimate     expected time and cost of an agent
 *   - RunSkill             a skill used in a run (agent_runs.skills)
 *   - AgentRunMetrics      the numbers both statistics answers share, with
 *                          MetricsPeriod / MetricsInterval / MetricsRun
 *   - AgentStats           statistics of one agent (GET /agents/:id/stats)
 *   - CuratorResult        the cross-session memory curator outcome
 *
 * The single-document run trace itself stays in `contracts/trace.ts` (RunTrace).
 */

// ---------------------------------------------------------------------------
// Multi-Agent Review
// ---------------------------------------------------------------------------

/** One agent run of a multi-agent run. Score, summary and findings only for `done`. */
export const AgentColumn = z.object({
  run_id: z.string(),
  /** Null when the agent was deleted, as is its name. */
  agent_id: z.string().nullable(),
  agent_name: z.string().nullable(),
  status: z.enum(['running', 'done', 'failed', 'cancelled']),
  error: z.string().nullable(),
  score: z.number().int().nullable(),
  summary: z.string().nullable(),
  duration_ms: z.number().int().nullable(),
  /** Null means unknown; 0 is a known cost. */
  cost_usd: z.number().nullable(),
  cost_estimated: z.boolean(),
  findings: z.array(FindingRecord),
});
export type AgentColumn = z.infer<typeof AgentColumn>;

/** What one finished agent said about a group; severity null = did not flag it. */
export const FindingGroupTake = z.object({
  run_id: z.string(),
  /** The highest severity of its findings in the group. */
  severity: Severity.nullable(),
  /** Ids of findings in the column of the same run. */
  finding_ids: z.array(z.string()),
});
export type FindingGroupTake = z.infer<typeof FindingGroupTake>;

/** Findings of the finished agents about one place. Computed, not stored. */
export const FindingGroup = z.object({
  file: z.string(),
  start_line: z.number().int(),
  end_line: z.number().int(),
  /** Title and severity of the most severe finding. */
  title: z.string(),
  severity: Severity,
  /** A finished agent did not flag it, or the highest severities differ. */
  is_conflict: z.boolean(),
  takes: z.array(FindingGroupTake),
});
export type FindingGroup = z.infer<typeof FindingGroup>;

/** Response of GET /multi-agent-runs/:id. */
export const MultiAgentRun = z.object({
  id: z.string(),
  repo_id: z.string(),
  pr_id: z.string(),
  pr_number: z.number().int(),
  pr_title: z.string(),
  ran_at: z.string(),
  columns: z.array(AgentColumn),
  /** Empty until all agents have ended. */
  groups: z.array(FindingGroup),
  /** Launch to the end of the last agent; null when it was not saved. */
  total_duration_ms: z.number().int().nullable(),
  /** Sum of the known costs; null when none is known. */
  total_cost_usd: z.number().nullable(),
  total_cost_estimated: z.boolean(),
  /** Ended runs without a known cost. */
  runs_without_cost: z.number().int(),
  /** The reviewed commit; null when the diff did not come from git. */
  commit_sha: z.string().nullable(),
  /** The PR's saved head is not `commit_sha`; false when that is unknown. */
  pr_changed: z.boolean(),
});
export type MultiAgentRun = z.infer<typeof MultiAgentRun>;

/** The most recently started multi-agent run of a repository or a PR. */
export const LatestMultiAgentRun = z.object({ id: z.string().nullable() });
export type LatestMultiAgentRun = z.infer<typeof LatestMultiAgentRun>;

/** Averages of the last finished local runs of an agent (GET /agents/run-estimates). */
export const AgentRunEstimate = z.object({
  agent_id: z.string(),
  avg_duration_ms: z.number().nullable(),
  avg_cost_usd: z.number().nullable(),
  /** True when any cost in the average is an estimate. */
  cost_estimated: z.boolean(),
});
export type AgentRunEstimate = z.infer<typeof AgentRunEstimate>;

// ---------------------------------------------------------------------------
// Run metrics, shared by GET /agents/:id/stats and GET /agents/performance
// ---------------------------------------------------------------------------

/** A skill whose text was sent to the model in a run, with its name at that time. */
export const RunSkill = z.object({ id: z.string(), name: z.string() });
export type RunSkill = z.infer<typeof RunSkill>;

/** ISO moments; `start` belongs to the period, `end` does not. */
export const MetricsPeriod = z.object({ start: z.string(), end: z.string() });
export type MetricsPeriod = z.infer<typeof MetricsPeriod>;

/**
 * The numbers of a set of finished runs (done, failed, cancelled). `null` means
 * unknown and is never replaced by 0; a cost of 0 is a known cost.
 */
export const AgentRunMetrics = z.object({
  runs: z.number().int(),
  failed_runs: z.number().int(),
  /** Sum of the known costs = billed + estimated. */
  total_cost_usd: z.number().nullable(),
  /** Reported by the provider; null when no run has such a cost. */
  billed_cost_usd: z.number().nullable(),
  /** Tokens × list price; null when no run has such a cost. */
  estimated_cost_usd: z.number().nullable(),
  /** Runs without a known cost; they are not in the total. */
  runs_without_cost: z.number().int(),
  /** Per run with a known cost. */
  avg_cost_usd: z.number().nullable(),
  /** Of the `done` runs only. */
  avg_duration_ms: z.number().nullable(),
  accepted: z.number().int(),
  /** Accepted + dismissed findings. */
  decisions: z.number().int(),
  /** accepted / decisions, 0..1; null without decisions. */
  accept_rate: z.number().min(0).max(1).nullable(),
});
export type AgentRunMetrics = z.infer<typeof AgentRunMetrics>;

/** Runs and findings by severity in one part of the period (lists: oldest → newest). */
export const MetricsInterval = MetricsPeriod.extend({
  runs: z.number().int(),
  critical: z.number().int(),
  warning: z.number().int(),
  suggestion: z.number().int(),
});
export type MetricsInterval = z.infer<typeof MetricsInterval>;

/** One finished run. */
export const MetricsRun = z.object({
  run_id: z.string(),
  started_at: z.string(),
  status: z.enum(['done', 'failed', 'cancelled']),
  duration_ms: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
  cost_estimated: z.boolean(),
});
export type MetricsRun = z.infer<typeof MetricsRun>;

// ---------------------------------------------------------------------------
// Per-agent Stats (GET /agents/:id/stats)
// ---------------------------------------------------------------------------

export const AgentStats = AgentRunMetrics.extend({
  agent_id: z.string(),
  agent_name: z.string(),
  period: MetricsPeriod,
  intervals: z.array(MetricsInterval),
  findings_by_category: z.array(z.object({ category: z.string(), count: z.number().int() })),
  skills: z.object({
    /** Runs that recorded their skills; `share` is a part of these. */
    runs_with_data: z.number().int(),
    items: z.array(
      RunSkill.extend({ runs: z.number().int(), share: z.number().min(0).max(1) }),
    ),
  }),
  /** Every run of the period, newest first. */
  history: z.array(
    MetricsRun.extend({
      pr_id: z.string().nullable(),
      pr_number: z.number().int().nullable(),
      tokens_in: z.number().int().nullable(),
      tokens_out: z.number().int().nullable(),
      /** Saved findings of the run. */
      findings_count: z.number().int(),
      source: z.enum(['local', 'ci']),
    }),
  ),
});
export type AgentStats = z.infer<typeof AgentStats>;

// ---------------------------------------------------------------------------
// Cross-session memory curator
// ---------------------------------------------------------------------------

/** A merge the curator performed (or would perform in dry-run). */
export const CuratorMerge = z.object({
  kept_id: z.string(),
  merged_ids: z.array(z.string()),
  content: z.string(),
  similarity: z.number(),
});
export type CuratorMerge = z.infer<typeof CuratorMerge>;

export const CuratorResult = z.object({
  scanned: z.number().int(),
  merges: z.array(CuratorMerge),
  removed: z.number().int(),
  dry_run: z.boolean(),
});
export type CuratorResult = z.infer<typeof CuratorResult>;
