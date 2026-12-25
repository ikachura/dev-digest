import { z } from 'zod';
import { Severity } from './findings.js';

/**
 * A5 — Observability / Multi-agent contracts (L07).
 *
 * These are NEW contracts (A5 owns this file; the barrel re-exports it). They
 * sit alongside A2's `review-api.ts`:
 *   - MultiAgentRun        the response of POST /pulls/:id/multi-agent-run
 *   - AgentColumn          one agent's column in the multi-agent view
 *   - Conflict / ConflictTake  where agents disagree on the same file:line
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

/** A finding as surfaced in a multi-agent column (subset of FindingRecord). */
export const AgentColumnFinding = z.object({
  id: z.string(),
  severity: Severity,
  category: z.string(),
  title: z.string(),
  file: z.string(),
  start_line: z.number().int(),
  kind: z.string().nullish(),
});
export type AgentColumnFinding = z.infer<typeof AgentColumnFinding>;

/** One agent's result column in the multi-agent review. */
export const AgentColumn = z.object({
  run_id: z.string(),
  agent_id: z.string(),
  agent_name: z.string(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  status: z.enum(['done', 'failed', 'running']),
  verdict: z.string().nullable(),
  score: z.number().int().nullable(),
  summary: z.string().nullable(),
  duration_ms: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
  findings: z.array(AgentColumnFinding),
});
export type AgentColumn = z.infer<typeof AgentColumn>;

/** One agent's stance on a contended file:line. */
export const ConflictTake = z.object({
  agent_id: z.string(),
  persona: z.string(),
  /** Severity if the agent flagged it, or 'ignored' when it did not. */
  verdict: z.union([Severity, z.literal('ignored')]),
  note: z.string(),
});
export type ConflictTake = z.infer<typeof ConflictTake>;

/**
 * A conflict = a file:line that at least one agent flagged and at least one
 * other agent (that also reviewed) did NOT, OR where agents assigned divergent
 * severities. Computed from persisted findings; not stored.
 */
export const Conflict = z.object({
  file: z.string(),
  line: z.number().int(),
  title: z.string(),
  takes: z.array(ConflictTake),
});
export type Conflict = z.infer<typeof Conflict>;

/** Response of POST /pulls/:id/multi-agent-run and GET /pulls/:id/multi-agent. */
export const MultiAgentRun = z.object({
  id: z.string(),
  pr_id: z.string(),
  pr_number: z.number().int().nullish(),
  ran_at: z.string(),
  agent_count: z.number().int(),
  total_duration_ms: z.number().int(),
  total_cost_usd: z.number().nullable(),
  columns: z.array(AgentColumn),
  conflicts: z.array(Conflict),
});
export type MultiAgentRun = z.infer<typeof MultiAgentRun>;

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
