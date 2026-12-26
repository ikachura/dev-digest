import { and, desc, eq, gt, inArray, isNotNull, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type {
  CiResultArtifact,
  CiRun,
  CiRunReason,
  CiRunStatus,
  RunTrace,
  Verdict,
  WorkflowRun,
} from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { Installation, LastRun } from './installation.domain.js';
import { runUrl, type RunState } from './result.domain.js';

export type NewInstallation = Omit<
  Installation,
  'id' | 'agentName' | 'installedAt' | 'targetType' | 'lastAcceptedVersion' | 'lastAcceptedRunAt'
>;

/** One read of a GitHub run. `accepted` only for a result that passed every check. */
export interface RunRecord {
  repo: string;
  run: WorkflowRun;
  state: RunState;
  /** Whose run it is, when that is known. */
  installation: Installation | null;
  accepted: { result: CiResultArtifact; trace: RunTrace } | null;
}

/** Data access of Export to CI. Every query is scoped by `workspaceId`. */
export class CiRepository {
  constructor(private db: Db) {}

  /** Latest export first. */
  async listInstallations(workspaceId: string): Promise<Installation[]> {
    const rows = await this.db
      .select({ row: t.ciInstallations, agentName: t.agents.name })
      .from(t.ciInstallations)
      .innerJoin(t.agents, eq(t.agents.id, t.ciInstallations.agentId))
      .where(eq(t.ciInstallations.workspaceId, workspaceId))
      .orderBy(desc(t.ciInstallations.installedAt), desc(t.ciInstallations.id));
    return rows.map(({ row, agentName }) => ({ ...row, agentName }));
  }

  /** Save a successful export; a repeated one updates the row. */
  async saveInstallation(workspaceId: string, values: NewInstallation): Promise<void> {
    await this.db.transaction(async (tx) => {
      // Another id under this name: the accepted results belong to a deleted repository.
      await tx
        .update(t.ciInstallations)
        .set({ lastAcceptedVersion: null, lastAcceptedRunAt: null })
        .where(
          and(
            eq(t.ciInstallations.workspaceId, workspaceId),
            eq(t.ciInstallations.repo, values.repo),
            ne(t.ciInstallations.githubRepoId, values.githubRepoId),
          ),
        );
      const row = { ...values, workspaceId, targetType: 'gha' as const, installedAt: new Date() };
      await tx
        .insert(t.ciInstallations)
        .values(row)
        .onConflictDoUpdate({
          target: [t.ciInstallations.workspaceId, t.ciInstallations.agentId, t.ciInstallations.repo],
          set: row,
        });
    });
  }

  /** What is saved about these runs, by GitHub's run id. */
  async savedRuns(
    workspaceId: string,
    githubRepoId: number,
    githubRunIds: number[],
  ): Promise<Map<number, { attempt: number; status: string | null }>> {
    if (githubRunIds.length === 0) return new Map();
    const rows = await this.db
      .select({
        id: t.ciRuns.githubRunId,
        attempt: t.ciRuns.runAttempt,
        status: t.ciRuns.status,
      })
      .from(t.ciRuns)
      .where(
        and(
          eq(t.ciRuns.workspaceId, workspaceId),
          eq(t.ciRuns.githubRepoId, githubRepoId),
          inArray(t.ciRuns.githubRunId, githubRunIds),
        ),
      );
    return new Map(rows.map((r) => [r.id, r]));
  }

  /**
   * One row per GitHub run. It changes only for a newer attempt, or for the same
   * attempt while it was saved as running; otherwise nothing at all is written and
   * the answer is false. The row stays locked until the end of the transaction, so
   * two readers write one after the other.
   */
  async saveRun(workspaceId: string, record: RunRecord): Promise<boolean> {
    const { run, state, installation, accepted } = record;
    const startedAt = new Date(run.started_at);
    const result = accepted?.result ?? null;
    const values = {
      runAttempt: run.attempt,
      ciInstallationId: installation?.id ?? null,
      agentId: installation?.agentId ?? null,
      agentName: installation?.agentName ?? null,
      prNumber: result?.pr_number ?? run.pr_number,
      ranAt: startedAt,
      status: state.status,
      reason: state.reason,
      verdict: result?.verdict ?? null,
      findingsCount: result?.findings_count ?? null,
      costUsd: result?.cost_usd ?? null,
      costEstimated: result?.cost_estimated ?? false,
      durationMs: result?.duration_ms ?? null,
    };

    return this.db.transaction(async (tx) => {
      const [saved] = await tx
        .insert(t.ciRuns)
        .values({
          ...values,
          workspaceId,
          githubRepoId: run.repository_id,
          repo: record.repo,
          githubRunId: run.id,
          githubUrl: runUrl(record.repo, run.id),
          source: 'gha',
        })
        .onConflictDoUpdate({
          target: [t.ciRuns.workspaceId, t.ciRuns.githubRepoId, t.ciRuns.githubRunId],
          set: {
            ...values,
            // A re-run without a result may not name its PR; the known number stays.
            prNumber: sql`coalesce(excluded.pr_number, ${t.ciRuns.prNumber})`,
          },
          setWhere: or(
            lt(t.ciRuns.runAttempt, run.attempt),
            and(eq(t.ciRuns.runAttempt, run.attempt), eq(t.ciRuns.status, 'running')),
          ),
        })
        .returning({ id: t.ciRuns.id, agentRunId: t.ciRuns.agentRunId });
      if (!saved) return false;
      if (!accepted || !installation) return true;

      const agentRunId = await saveAgentRun(tx, workspaceId, saved.agentRunId, {
        agentId: installation.agentId,
        ranAt: startedAt,
        ...accepted,
      });
      await tx.update(t.ciRuns).set({ agentRunId }).where(and(eq(t.ciRuns.id, saved.id), eq(t.ciRuns.workspaceId, workspaceId)));
      // Kept apart from the run: a failed re-run clears its row, not this.
      await tx
        .update(t.ciInstallations)
        .set({ lastAcceptedVersion: accepted.result.agent_version, lastAcceptedRunAt: startedAt })
        .where(
          and(
            eq(t.ciInstallations.workspaceId, workspaceId),
            eq(t.ciInstallations.id, installation.id),
            eq(t.ciInstallations.githubRepoId, run.repository_id),
            or(
              isNull(t.ciInstallations.lastAcceptedRunAt),
              lt(t.ciInstallations.lastAcceptedRunAt, startedAt),
            ),
          ),
        );
      return true;
    });
  }

  /** Newest first, `limit` + 1 rows at most: the extra one says that there are more. */
  async listRuns(
    workspaceId: string,
    opts: { agentId?: string; limit: number },
  ): Promise<CiRun[]> {
    const rows = await this.db
      .select({ row: t.ciRuns, currentName: t.agents.name })
      .from(t.ciRuns)
      .leftJoin(t.agents, eq(t.agents.id, t.ciRuns.agentId))
      .where(
        and(
          eq(t.ciRuns.workspaceId, workspaceId),
          listed(),
          opts.agentId ? eq(t.ciRuns.agentId, opts.agentId) : undefined,
        ),
      )
      .orderBy(sql`${t.ciRuns.ranAt} desc nulls last`, desc(t.ciRuns.id))
      .limit(opts.limit + 1);
    return rows.map(({ row, currentName }) => ({
      id: row.id,
      repo: row.repo,
      pr_number: row.prNumber,
      agent_id: row.agentId,
      agent: currentName ?? row.agentName,
      ran_at: row.ranAt?.toISOString() ?? null,
      status: row.status as CiRunStatus,
      reason: row.reason as CiRunReason | null,
      verdict: row.verdict as Verdict | null,
      findings_count: row.findingsCount,
      cost_usd: row.costUsd,
      cost_estimated: row.costEstimated,
      duration_ms: row.durationMs,
      run_url: runUrl(row.repo, row.githubRunId),
    }));
  }

  /** Last listed run of each installation of the agent, only in the repository it has now. */
  async lastRuns(workspaceId: string, agentId: string): Promise<Map<string, LastRun>> {
    const rows = await this.db
      .selectDistinctOn([t.ciInstallations.id], {
        installationId: t.ciInstallations.id,
        status: t.ciRuns.status,
        ranAt: t.ciRuns.ranAt,
        repo: t.ciRuns.repo,
        runId: t.ciRuns.githubRunId,
      })
      .from(t.ciRuns)
      .innerJoin(
        t.ciInstallations,
        and(
          eq(t.ciInstallations.id, t.ciRuns.ciInstallationId),
          eq(t.ciInstallations.githubRepoId, t.ciRuns.githubRepoId),
        ),
      )
      .where(
        and(
          eq(t.ciRuns.workspaceId, workspaceId),
          eq(t.ciInstallations.agentId, agentId),
          listed(),
        ),
      )
      .orderBy(t.ciInstallations.id, sql`${t.ciRuns.ranAt} desc nulls last`, desc(t.ciRuns.id));
    return new Map(
      rows.map((r) => [
        r.installationId,
        {
          status: r.status as CiRunStatus,
          ran_at: r.ranAt?.toISOString() ?? null,
          run_url: runUrl(r.repo, r.runId),
        },
      ]),
    );
  }
}

const RUNNING_LIMIT_MS = 24 * 60 * 60 * 1000;

/**
 * Null status = read, but not listed. A job ends after 15 minutes, so a row that is
 * "running" for a day is one that is no longer read: its end is not known.
 */
function listed() {
  return and(
    isNotNull(t.ciRuns.status),
    or(
      ne(t.ciRuns.status, 'running'),
      gt(t.ciRuns.ranAt, new Date(Date.now() - RUNNING_LIMIT_MS)),
    ),
  );
}

/** The transaction handle has the query methods of `Db`. */
type Writer = Pick<Db, 'insert' | 'update'>;

/** The statistics row of an accepted result, with its trace; a new attempt updates both. */
async function saveAgentRun(
  tx: Writer,
  workspaceId: string,
  existingId: string | null,
  run: { agentId: string; ranAt: Date; result: CiResultArtifact; trace: RunTrace },
): Promise<string> {
  const { result, trace } = run;
  const values = {
    agentId: run.agentId,
    ranAt: run.ranAt,
    provider: result.provider,
    model: result.model,
    durationMs: result.duration_ms,
    tokensIn: result.tokens_in,
    tokensOut: result.tokens_out,
    costUsd: result.cost_usd,
    costEstimated: result.cost_estimated,
    findingsCount: result.findings_count,
    grounding: result.grounding,
    blockers: result.blockers,
  };
  let id = existingId;
  if (id) {
    await tx
      .update(t.agentRuns)
      .set(values)
      .where(and(eq(t.agentRuns.id, id), eq(t.agentRuns.workspaceId, workspaceId)));
  } else {
    // No PR: CI runs are not part of the PR page (AC-37).
    const [row] = await tx
      .insert(t.agentRuns)
      .values({ ...values, workspaceId, prId: null, status: 'done', source: 'ci' })
      .returning({ id: t.agentRuns.id });
    id = row!.id;
  }
  await tx
    .insert(t.runTraces)
    .values({ runId: id, trace })
    .onConflictDoUpdate({ target: t.runTraces.runId, set: { trace } });
  return id;
}
