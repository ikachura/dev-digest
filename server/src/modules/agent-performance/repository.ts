import { and, asc, count, desc, eq, gte, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { COUNTED_STATUSES } from './constants.js';
import type { AgentRef, CategoryCount, CountedRun, Period } from './performance.domain.js';

/** The transaction handle has the query methods of `Db`. */
type Reader = Pick<Db, 'select'>;

/** One answer = one snapshot of the saved data, and nothing can be written (AC-7, AC-42). */
const SNAPSHOT = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const;

/**
 * Agent performance data-access: read-only. It selects and counts findings per
 * run; every rule of counting is in `performance.domain.ts`. The number of
 * queries does not depend on the number of agents or runs.
 */
export class AgentPerformanceRepository {
  constructor(private db: Db) {}

  async readWorkspace(
    workspaceId: string,
    period: Period,
  ): Promise<{ agents: AgentRef[]; runs: CountedRun[]; hasFinishedRuns: boolean }> {
    return this.db.transaction(async (tx) => {
      const agents = await tx
        .select({ id: t.agents.id, name: t.agents.name })
        .from(t.agents)
        .where(eq(t.agents.workspaceId, workspaceId))
        .orderBy(asc(t.agents.name), asc(t.agents.id));
      const runs = await this.countedRuns(tx, workspaceId, period);
      const finished = await tx
        .select({ id: t.agentRuns.id })
        .from(t.agentRuns)
        .where(finishedRuns(workspaceId))
        .limit(1);
      return { agents, runs, hasFinishedRuns: finished.length > 0 };
    }, SNAPSHOT);
  }

  /** Undefined when the agent is not in the workspace. */
  async readAgent(
    workspaceId: string,
    agentId: string,
    period: Period,
  ): Promise<{ agent: AgentRef; runs: CountedRun[]; categories: CategoryCount[] } | undefined> {
    return this.db.transaction(async (tx) => {
      const [agent] = await tx
        .select({ id: t.agents.id, name: t.agents.name })
        .from(t.agents)
        .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.id, agentId)));
      if (!agent) return undefined;
      const runs = await this.countedRuns(tx, workspaceId, period, agentId);
      const categories = await tx
        .select({ category: t.findings.category, count: count() })
        .from(t.findings)
        .innerJoin(t.reviews, reviewOfFinding(workspaceId))
        .innerJoin(t.agentRuns, eq(t.agentRuns.id, t.reviews.runId))
        .where(countedIn(workspaceId, period, agentId))
        .groupBy(t.findings.category)
        .orderBy(desc(count()), asc(t.findings.category));
      return { agent, runs, categories };
    }, SNAPSHOT);
  }

  /** Newest first; the id breaks ties, so both answers add the same rows in the same order. */
  private async countedRuns(
    db: Reader,
    workspaceId: string,
    period: Period,
    agentId?: string,
  ): Promise<CountedRun[]> {
    // Not limited to the period on purpose. With `agent_runs` joined in here, stale
    // statistics of `ran_at` make Postgres repeat this whole part for every run:
    // 16 s in place of 0.02 s for 10,000 runs.
    const found = db
      .select({
        runId: t.reviews.runId,
        total: countWhere(sql`true`).as('total'),
        critical: countWhere(eq(t.findings.severity, 'CRITICAL')).as('critical'),
        warning: countWhere(eq(t.findings.severity, 'WARNING')).as('warning'),
        suggestion: countWhere(eq(t.findings.severity, 'SUGGESTION')).as('suggestion'),
        accepted: countWhere(sql`${t.findings.acceptedAt} is not null`).as('accepted'),
        decisions: countWhere(
          sql`${t.findings.acceptedAt} is not null or ${t.findings.dismissedAt} is not null`,
        ).as('decisions'),
      })
      .from(t.findings)
      .innerJoin(t.reviews, reviewOfFinding(workspaceId))
      .where(isNotNull(t.reviews.runId))
      .groupBy(t.reviews.runId)
      .as('found');

    const rows = await db
      .select({
        id: t.agentRuns.id,
        agentId: t.agentRuns.agentId,
        ranAt: t.agentRuns.ranAt,
        status: t.agentRuns.status,
        provider: t.agentRuns.provider,
        model: t.agentRuns.model,
        durationMs: t.agentRuns.durationMs,
        tokensIn: t.agentRuns.tokensIn,
        tokensOut: t.agentRuns.tokensOut,
        costUsd: t.agentRuns.costUsd,
        costEstimated: t.agentRuns.costEstimated,
        source: t.agentRuns.source,
        skills: t.agentRuns.skills,
        // From the joined row: the run's own pr_id may point to another workspace.
        prId: t.pullRequests.id,
        prNumber: t.pullRequests.number,
        savedFindingsCount: t.agentRuns.findingsCount,
        total: found.total,
        critical: found.critical,
        warning: found.warning,
        suggestion: found.suggestion,
        accepted: found.accepted,
        decisions: found.decisions,
      })
      .from(t.agentRuns)
      .leftJoin(
        t.pullRequests,
        and(eq(t.pullRequests.id, t.agentRuns.prId), eq(t.pullRequests.workspaceId, workspaceId)),
      )
      .leftJoin(found, eq(found.runId, t.agentRuns.id))
      .where(countedIn(workspaceId, period, agentId))
      .orderBy(desc(t.agentRuns.ranAt), desc(t.agentRuns.id));

    return rows.map(({ total, critical, warning, suggestion, accepted, decisions, ...run }) => ({
      ...run,
      status: run.status as CountedRun['status'], // limited by `finishedRuns`
      findings: {
        total: total ?? 0,
        critical: critical ?? 0,
        warning: warning ?? 0,
        suggestion: suggestion ?? 0,
        accepted: accepted ?? 0,
        decisions: decisions ?? 0,
      },
    }));
  }
}

function finishedRuns(workspaceId: string) {
  return and(
    eq(t.agentRuns.workspaceId, workspaceId),
    inArray(t.agentRuns.status, [...COUNTED_STATUSES]),
  );
}

function countedIn(workspaceId: string, period: Period, agentId?: string) {
  return and(
    finishedRuns(workspaceId),
    gte(t.agentRuns.ranAt, period.start),
    lt(t.agentRuns.ranAt, period.end),
    agentId ? eq(t.agentRuns.agentId, agentId) : undefined,
  );
}

function reviewOfFinding(workspaceId: string) {
  return and(eq(t.reviews.id, t.findings.reviewId), eq(t.reviews.workspaceId, workspaceId));
}

function countWhere(condition: ReturnType<typeof eq>) {
  return sql<number>`(count(*) filter (where ${condition}))::int`;
}
