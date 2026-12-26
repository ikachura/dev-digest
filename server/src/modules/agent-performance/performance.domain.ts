import type {
  AgentPerf,
  AgentPerfGroup,
  AgentRunMetrics,
  AgentStats,
  MetricsInterval,
  MetricsPeriod,
  MetricsRun,
  ModelCost,
  RunSkill,
} from '@devdigest/shared';
import { COUNTED_STATUSES, DAY_MS, INTERVAL_STEPS, RECENT_RUNS } from './constants.js';

/**
 * The rules of counting of SPEC-06, used by both routes so that the same agent
 * and period give the same numbers. Every list of runs is NEWEST FIRST.
 */

/** `start` belongs to the period, `end` does not. */
export interface Period {
  start: Date;
  end: Date;
}

/** Nothing = 30 days. A custom range has both `from` and `to` (checked by the route). */
export interface PeriodRequest {
  period?: '1d' | '30d';
  from?: Date;
  to?: Date;
}

export interface AgentRef {
  id: string;
  name: string;
}

/** Saved findings of one run. A decision is an accepted or dismissed finding. */
export interface RunFindings {
  total: number;
  critical: number;
  warning: number;
  suggestion: number;
  accepted: number;
  decisions: number;
}

/** A finished run that started in the period. */
export interface CountedRun {
  id: string;
  /** Null when the agent was deleted. */
  agentId: string | null;
  ranAt: Date;
  status: (typeof COUNTED_STATUSES)[number];
  provider: string | null;
  model: string | null;
  durationMs: number | null;
  tokensIn: number | null;
  tokensOut: number | null;
  costUsd: number | null;
  costEstimated: boolean;
  source: 'local' | 'ci';
  /** Null = no record, [] = the run used no skills. */
  skills: RunSkill[] | null;
  prId: string | null;
  prNumber: number | null;
  /** The number saved with the run; a CI run has no saved findings, only this. */
  savedFindingsCount: number | null;
  findings: RunFindings;
}

export interface CategoryCount {
  category: string;
  count: number;
}

export function resolvePeriod(request: PeriodRequest, now: Date): Period {
  if (request.from && request.to) return { start: request.from, end: request.to };
  const days = request.period === '1d' ? 1 : 30;
  return { start: new Date(now.getTime() - days * DAY_MS), end: now };
}

export function metricsOf(runs: readonly CountedRun[]): AgentRunMetrics {
  let failed = 0;
  let withCost = 0;
  let total = 0;
  let billed: number | null = null;
  let estimated: number | null = null;
  let timed = 0;
  let duration = 0;
  let accepted = 0;
  let decisions = 0;

  for (const run of runs) {
    if (run.status === 'failed') failed += 1;
    if (run.costUsd !== null) {
      withCost += 1;
      total += run.costUsd;
      if (run.costEstimated) estimated = (estimated ?? 0) + run.costUsd;
      else billed = (billed ?? 0) + run.costUsd;
    }
    if (run.status === 'done' && run.durationMs !== null) {
      timed += 1;
      duration += run.durationMs;
    }
    accepted += run.findings.accepted;
    decisions += run.findings.decisions;
  }

  return {
    runs: runs.length,
    failed_runs: failed,
    total_cost_usd: withCost > 0 ? total : null,
    billed_cost_usd: billed,
    estimated_cost_usd: estimated,
    runs_without_cost: runs.length - withCost,
    avg_cost_usd: withCost > 0 ? total / withCost : null,
    avg_duration_ms: timed > 0 ? duration / timed : null,
    accepted,
    decisions,
    accept_rate: decisions > 0 ? accepted / decisions : null,
  };
}

/** Intervals counted back from the end of the period, returned oldest first. */
export function intervalsOf(period: Period, runs: readonly CountedRun[]): MetricsInterval[] {
  const start = period.start.getTime();
  const end = period.end.getTime();
  const step = INTERVAL_STEPS.find((s) => end - start <= s.upTo)!.step;
  const count = Math.ceil((end - start) / step);

  const intervals: MetricsInterval[] = Array.from({ length: count }, (_, i) => {
    const stepsBack = count - 1 - i;
    return {
      start: new Date(Math.max(start, end - (stepsBack + 1) * step)).toISOString(),
      end: new Date(end - stepsBack * step).toISOString(),
      runs: 0,
      critical: 0,
      warning: 0,
      suggestion: 0,
    };
  });

  for (const run of runs) {
    // An interval holds its start and not its end, hence `ceil`.
    const interval = intervals[count - Math.ceil((end - run.ranAt.getTime()) / step)];
    if (!interval) continue;
    interval.runs += 1;
    interval.critical += run.findings.critical;
    interval.warning += run.findings.warning;
    interval.suggestion += run.findings.suggestion;
  }
  return intervals;
}

/** Equal numbers of runs: the agent whose last run started later. */
export function mostActiveAgentId(
  runs: readonly CountedRun[],
  agentIds: ReadonlySet<string>,
): string | null {
  // Runs are newest first, so the map holds the agents by their last run.
  const counts = new Map<string, number>();
  for (const { agentId } of runs) {
    if (agentId !== null && agentIds.has(agentId)) counts.set(agentId, (counts.get(agentId) ?? 0) + 1);
  }
  let best: string | null = null;
  let most = 0;
  for (const [id, count] of counts) {
    if (count > most) {
      best = id;
      most = count;
    }
  }
  return best;
}

/** By the provider and model saved with the run; the most expensive first, unknown costs last. */
export function costByModel(runs: readonly CountedRun[]): ModelCost[] {
  const groups = groupBy(runs, (r) => (r.model === null ? '' : JSON.stringify([r.provider, r.model])));
  return [...groups.values()]
    .map((group) => {
      const { model, provider } = group[0]!;
      const { runs: count, total_cost_usd, estimated_cost_usd } = metricsOf(group);
      return {
        provider: model === null ? null : provider,
        model,
        runs: count,
        total_cost_usd,
        estimated_cost_usd,
      };
    })
    .sort((a, b) => (b.total_cost_usd ?? -1) - (a.total_cost_usd ?? -1) || b.runs - a.runs);
}

/** A renamed skill stays one item; its name is the one of its newest run. */
export function skillUse(runs: readonly CountedRun[]): AgentStats['skills'] {
  const used = new Map<string, { name: string; runIds: Set<string> }>();
  let withData = 0;
  for (const run of runs) {
    if (run.skills === null) continue;
    withData += 1;
    for (const skill of run.skills) {
      const entry = used.get(skill.id) ?? { name: skill.name, runIds: new Set<string>() };
      entry.runIds.add(run.id);
      used.set(skill.id, entry);
    }
  }
  const items = [...used].map(([id, { name, runIds }]) => ({
    id,
    name,
    runs: runIds.size,
    share: runIds.size / withData,
  }));
  items.sort((a, b) => b.runs - a.runs || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { runs_with_data: withData, items };
}

export function buildAgentPerf(input: {
  period: Period;
  agents: readonly AgentRef[];
  runs: readonly CountedRun[];
  hasFinishedRuns: boolean;
}): AgentPerf {
  const { period, agents, runs } = input;
  const agentIds = new Set(agents.map((a) => a.id));
  // Whatever has no row of its own is in the common group, so the rows add up to the total.
  const byAgent = groupBy(runs, (r) => (r.agentId !== null && agentIds.has(r.agentId) ? r.agentId : null));
  const deleted = byAgent.get(null);
  return {
    period: toPeriod(period),
    has_finished_runs: input.hasFinishedRuns,
    summary: metricsOf(runs),
    most_active_agent_id: mostActiveAgentId(runs, agentIds),
    intervals: intervalsOf(period, runs),
    agents: agents.map((a) => ({ agent_id: a.id, agent_name: a.name, ...perfGroup(byAgent.get(a.id) ?? []) })),
    deleted_agents: deleted ? perfGroup(deleted) : null,
    cost_by_model: costByModel(runs),
  };
}

export function buildAgentStats(input: {
  period: Period;
  agent: AgentRef;
  runs: readonly CountedRun[];
  categories: readonly CategoryCount[];
}): AgentStats {
  const { period, agent, runs } = input;
  return {
    agent_id: agent.id,
    agent_name: agent.name,
    period: toPeriod(period),
    ...metricsOf(runs),
    intervals: intervalsOf(period, runs),
    findings_by_category: [...input.categories],
    skills: skillUse(runs),
    history: runs.map((run) => ({
      ...toMetricsRun(run),
      pr_id: run.prId,
      pr_number: run.prNumber,
      // Tokens of a failed or cancelled run are not known (AC-33).
      tokens_in: run.status === 'done' ? run.tokensIn : null,
      tokens_out: run.status === 'done' ? run.tokensOut : null,
      findings_count: run.source === 'ci' ? (run.savedFindingsCount ?? 0) : run.findings.total,
      source: run.source,
    })),
  };
}

function perfGroup(runs: readonly CountedRun[]): AgentPerfGroup {
  return {
    ...metricsOf(runs),
    last_run_at: runs[0]?.ranAt.toISOString() ?? null,
    recent_runs: runs.slice(0, RECENT_RUNS).map(toMetricsRun),
  };
}

function toMetricsRun(run: CountedRun): MetricsRun {
  return {
    run_id: run.id,
    started_at: run.ranAt.toISOString(),
    status: run.status,
    duration_ms: run.durationMs,
    cost_usd: run.costUsd,
    cost_estimated: run.costUsd !== null && run.costEstimated,
  };
}

function toPeriod(period: Period): MetricsPeriod {
  return { start: period.start.toISOString(), end: period.end.toISOString() };
}

/** Keeps the order of the runs inside a group and of the groups by their first run. */
function groupBy<K>(runs: readonly CountedRun[], keyOf: (run: CountedRun) => K): Map<K, CountedRun[]> {
  const groups = new Map<K, CountedRun[]>();
  for (const run of runs) {
    const key = keyOf(run);
    const group = groups.get(key);
    if (group) group.push(run);
    else groups.set(key, [run]);
  }
  return groups;
}
