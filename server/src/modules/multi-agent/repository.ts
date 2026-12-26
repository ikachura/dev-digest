import { and, asc, desc, eq, exists, isNotNull, lte, ne, or, sql } from 'drizzle-orm';
import type { AgentRunEstimate, FindingRecord } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { findingRowToDto } from '../reviews/helpers.js';
import { ESTIMATE_RUNS } from './constants.js';
import type { SavedAgentRun, SavedParent } from './result.domain.js';

/** One answer = one snapshot of the saved data, and nothing can be written. */
const SNAPSHOT = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const;

/**
 * Multi-agent runs, read-only; launching and ending them belongs to `reviews`.
 * Every table is limited to the workspace.
 */
export class MultiAgentRepository {
  constructor(private db: Db) {}

  /** Undefined when the run is not in the workspace. */
  async readRun(
    workspaceId: string,
    id: string,
  ): Promise<{ parent: SavedParent; runs: SavedAgentRun[] } | undefined> {
    return this.db.transaction(async (tx) => {
      const [parent] = await tx
        .select({
          id: t.multiAgentRuns.id,
          repoId: t.pullRequests.repoId,
          prId: t.pullRequests.id,
          prNumber: t.pullRequests.number,
          prTitle: t.pullRequests.title,
          headSha: t.pullRequests.headSha,
          ranAt: t.multiAgentRuns.ranAt,
          finishedAt: t.multiAgentRuns.finishedAt,
          commitSha: t.multiAgentRuns.commitSha,
        })
        .from(t.multiAgentRuns)
        .innerJoin(t.pullRequests, pullOfParent(workspaceId))
        .where(and(eq(t.multiAgentRuns.id, id), eq(t.multiAgentRuns.workspaceId, workspaceId)));
      if (!parent) return undefined;

      const ownRuns = and(
        eq(t.agentRuns.multiAgentRunId, id),
        eq(t.agentRuns.workspaceId, workspaceId),
      );
      const runs = await tx
        .select({
          id: t.agentRuns.id,
          agentId: t.agents.id,
          agentName: t.agents.name,
          status: t.agentRuns.status,
          error: t.agentRuns.error,
          durationMs: t.agentRuns.durationMs,
          costUsd: t.agentRuns.costUsd,
          costEstimated: t.agentRuns.costEstimated,
          review: { id: t.reviews.id, score: t.reviews.score, summary: t.reviews.summary },
        })
        .from(t.agentRuns)
        .leftJoin(
          t.agents,
          and(eq(t.agents.id, t.agentRuns.agentId), eq(t.agents.workspaceId, workspaceId)),
        )
        .leftJoin(t.reviews, reviewOfRun(workspaceId))
        .where(ownRuns);
      const findings = await tx
        .select({ runId: t.agentRuns.id, finding: t.findings })
        .from(t.findings)
        .innerJoin(t.reviews, eq(t.reviews.id, t.findings.reviewId))
        .innerJoin(t.agentRuns, reviewOfRun(workspaceId))
        .where(and(ownRuns, eq(t.agentRuns.status, 'done')));

      const byRun = new Map<string, FindingRecord[]>();
      for (const { runId, finding } of findings) {
        const list = byRun.get(runId) ?? [];
        list.push(findingRowToDto(finding));
        byRun.set(runId, list);
      }
      return {
        parent,
        runs: runs.map((run) => ({
          ...run,
          status: run.status as SavedAgentRun['status'], // the only values `reviews` writes
          findings: byRun.get(run.id) ?? [],
        })),
      };
    }, SNAPSHOT);
  }

  /** Id of the most recently started run that has something to show. */
  async latestRunId(
    workspaceId: string,
    of: { repoId: string } | { prId: string },
  ): Promise<string | null> {
    const [row] = await this.db
      .select({ id: t.multiAgentRuns.id })
      .from(t.multiAgentRuns)
      .innerJoin(t.pullRequests, pullOfParent(workspaceId))
      .where(
        and(
          eq(t.multiAgentRuns.workspaceId, workspaceId),
          'repoId' in of ? eq(t.pullRequests.repoId, of.repoId) : eq(t.pullRequests.id, of.prId),
          exists(this.shownRunOf(workspaceId)),
        ),
      )
      // The id only keeps the answer the same when two launches have equal times.
      .orderBy(desc(t.multiAgentRuns.ranAt), desc(t.multiAgentRuns.id))
      .limit(1);
    return row?.id ?? null;
  }

  /** An agent without a finished local run has no entry. */
  async runEstimates(workspaceId: string): Promise<AgentRunEstimate[]> {
    const { agentId, ranAt, id } = t.agentRuns;
    const ranked = this.db
      .select({
        agentId,
        durationMs: t.agentRuns.durationMs,
        costUsd: t.agentRuns.costUsd,
        costEstimated: t.agentRuns.costEstimated,
        rank: sql<number>`row_number() over (partition by ${agentId} order by ${ranAt} desc, ${id} desc)`.as(
          'rank',
        ),
      })
      .from(t.agentRuns)
      .where(
        and(
          eq(t.agentRuns.workspaceId, workspaceId),
          eq(t.agentRuns.status, 'done'),
          eq(t.agentRuns.source, 'local'),
          isNotNull(agentId), // null = a deleted agent
        ),
      )
      .as('ranked');
    return this.db
      .select({
        agent_id: sql<string>`${ranked.agentId}`,
        // `avg` leaves out nulls: an unknown value is not a 0.
        avg_duration_ms: sql<number | null>`avg(${ranked.durationMs})::float8`,
        avg_cost_usd: sql<number | null>`avg(${ranked.costUsd})::float8`,
        cost_estimated: sql<boolean>`coalesce(bool_or(${ranked.costEstimated}) filter (where ${ranked.costUsd} is not null), false)`,
      })
      .from(ranked)
      .where(lte(ranked.rank, ESTIMATE_RUNS))
      .groupBy(ranked.agentId)
      .orderBy(asc(ranked.agentId));
  }

  /** The rule of `isShown` (result.domain.ts), for the parent of the outer query. */
  private shownRunOf(workspaceId: string) {
    return this.db
      .select({ id: t.agentRuns.id })
      .from(t.agentRuns)
      .leftJoin(t.reviews, reviewOfRun(workspaceId))
      .where(
        and(
          eq(t.agentRuns.multiAgentRunId, t.multiAgentRuns.id),
          eq(t.agentRuns.workspaceId, workspaceId),
          or(ne(t.agentRuns.status, 'done'), isNotNull(t.reviews.id)),
        ),
      );
  }
}

function pullOfParent(workspaceId: string) {
  return and(
    eq(t.pullRequests.id, t.multiAgentRuns.prId),
    eq(t.pullRequests.workspaceId, workspaceId),
  );
}

function reviewOfRun(workspaceId: string) {
  return and(eq(t.reviews.runId, t.agentRuns.id), eq(t.reviews.workspaceId, workspaceId));
}
