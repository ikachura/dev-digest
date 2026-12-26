import type { AgentColumn, FindingRecord, MultiAgentRun } from '@devdigest/shared';
import { compareFindings, groupFindings } from './grouping.domain.js';

/** The answer of one multi-agent run, made from its saved rows (SPEC-08). */

export interface SavedParent {
  id: string;
  repoId: string;
  prId: string;
  prNumber: number;
  prTitle: string;
  /** The head commit saved with the PR. */
  headSha: string;
  ranAt: Date;
  finishedAt: Date | null;
  commitSha: string | null;
}

export interface SavedAgentRun {
  id: string;
  /** Null when the agent was deleted, as is its name. */
  agentId: string | null;
  agentName: string | null;
  status: AgentColumn['status'];
  error: string | null;
  durationMs: number | null;
  costUsd: number | null;
  costEstimated: boolean;
  /** Null when the run has no saved result, or its review was deleted. */
  review: { score: number | null; summary: string | null } | null;
  findings: FindingRecord[];
}

/** Undefined when no agent run is left to show (AC-37). */
export function buildMultiAgentRun(
  parent: SavedParent,
  runs: readonly SavedAgentRun[],
): MultiAgentRun | undefined {
  const columns = runs.filter(isShown).sort(compareRuns).map(toColumn);
  if (columns.length === 0) return undefined;
  // By the statuses: `finishedAt` stays null when the server was restarted during the run.
  const ended = columns.every((c) => c.status !== 'running');
  return {
    id: parent.id,
    repo_id: parent.repoId,
    pr_id: parent.prId,
    pr_number: parent.prNumber,
    pr_title: parent.prTitle,
    ran_at: parent.ranAt.toISOString(),
    columns,
    groups: ended ? groupFindings(columns) : [],
    // Whole milliseconds, because `Date` holds no smaller part.
    total_duration_ms: parent.finishedAt ? parent.finishedAt.getTime() - parent.ranAt.getTime() : null,
    ...costTotals(columns),
    commit_sha: parent.commitSha,
    pr_changed: parent.commitSha !== null && parent.commitSha !== parent.headSha,
  };
}

/**
 * A finished run without its review is one whose review was deleted: it must not look
 * like "did not flag". The repository has the same rule in SQL (`shownRunOf`).
 */
function isShown(run: SavedAgentRun): boolean {
  return run.status !== 'done' || run.review !== null;
}

/** By agent name; deleted agents last. */
function compareRuns(a: SavedAgentRun, b: SavedAgentRun): number {
  return (
    Number(a.agentName === null) - Number(b.agentName === null) ||
    (a.agentName ?? '').localeCompare(b.agentName ?? '') ||
    a.id.localeCompare(b.id)
  );
}

function toColumn(run: SavedAgentRun): AgentColumn {
  const review = run.status === 'done' ? run.review : null;
  return {
    run_id: run.id,
    agent_id: run.agentId,
    agent_name: run.agentName,
    status: run.status,
    error: run.error,
    score: review?.score ?? null,
    summary: review?.summary ?? null,
    duration_ms: run.durationMs,
    cost_usd: run.costUsd,
    cost_estimated: run.costUsd !== null && run.costEstimated,
    findings: review ? [...run.findings].sort(compareFindings) : [],
  };
}

function costTotals(
  columns: readonly AgentColumn[],
): Pick<MultiAgentRun, 'total_cost_usd' | 'total_cost_estimated' | 'runs_without_cost'> {
  const costs = columns.flatMap((c) => (c.cost_usd === null ? [] : [c.cost_usd]));
  return {
    total_cost_usd: costs.length > 0 ? costs.reduce((sum, cost) => sum + cost, 0) : null,
    total_cost_estimated: columns.some((c) => c.cost_estimated),
    runs_without_cost: columns.filter((c) => c.status !== 'running' && c.cost_usd === null).length,
  };
}
