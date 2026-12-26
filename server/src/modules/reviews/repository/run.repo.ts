import { and, desc, eq, sql } from 'drizzle-orm';
import type { Db } from '../../../db/client.js';
import type { AgentRow, FindingRow } from '../../../db/rows.js';
import * as t from '../../../db/schema.js';
import type { Finding, RunSkill, RunSummary, RunTrace } from '@devdigest/shared';
import { markReviewed } from './pull.repo.js';
import { insertFindings, insertReview, type NewReview, type ReviewRow } from './review.repo.js';

/** What `finishParent` needs of a transaction. */
type Tx = Pick<Db, 'select' | 'update'>;

// ---- in-flight / history --------------------------------------------------

/** In-flight runs for a PR (status='running') — the server-side source of
 *  truth for "which agents are running now". Joined with the agent name. */
export async function activeRunsForPull(
  db: Db,
  workspaceId: string,
  prId: string,
): Promise<{ run_id: string; agent_id: string | null; agent_name: string | null; ran_at: string | null }[]> {
  const rows = await db
    .select({
      id: t.agentRuns.id,
      agentId: t.agentRuns.agentId,
      ranAt: t.agentRuns.ranAt,
      agentName: t.agents.name,
    })
    .from(t.agentRuns)
    .leftJoin(t.agents, eq(t.agents.id, t.agentRuns.agentId))
    .where(
      and(
        eq(t.agentRuns.workspaceId, workspaceId),
        eq(t.agentRuns.prId, prId),
        eq(t.agentRuns.status, 'running'),
      ),
    );
  return rows.map((r) => ({
    run_id: r.id,
    agent_id: r.agentId,
    agent_name: r.agentName ?? null,
    ran_at: r.ranAt ? r.ranAt.toISOString() : null,
  }));
}

/** All runs for a PR (any status), newest first — the PR run history. */
export async function listRunsForPull(
  db: Db,
  workspaceId: string,
  prId: string,
): Promise<RunSummary[]> {
  const rows = await db
    .select({ run: t.agentRuns, agentName: t.agents.name })
    .from(t.agentRuns)
    .leftJoin(t.agents, eq(t.agents.id, t.agentRuns.agentId))
    .where(and(eq(t.agentRuns.workspaceId, workspaceId), eq(t.agentRuns.prId, prId)))
    .orderBy(desc(t.agentRuns.ranAt), desc(t.agentRuns.id)); // runs of one launch share ran_at
  return rows.map(({ run, agentName }) => ({
    run_id: run.id,
    agent_id: run.agentId,
    agent_name: agentName ?? null,
    provider: run.provider,
    model: run.model,
    status: run.status,
    error: run.error,
    duration_ms: run.durationMs,
    tokens_in: run.tokensIn,
    tokens_out: run.tokensOut,
    cost_usd: run.costUsd,
    cost_estimated: run.costEstimated,
    findings_count: run.findingsCount,
    grounding: run.grounding,
    ran_at: run.ranAt ? run.ranAt.toISOString() : null,
    score: run.score,
    blockers: run.blockers,
  }));
}

/**
 * Delete one agent run (+ its trace via FK cascade) AND the review it produced.
 * Workspace-scoped. `reviews.run_id` has no FK to `agent_runs`, so the review
 * (and its findings, which DO cascade from `reviews`) must be removed explicitly
 * here — otherwise deleting a run from the timeline leaves its findings orphaned
 * in the Review Runs list below. The run goes first: that waits for a run that is
 * being completed, so its review is there to delete.
 */
export async function deleteAgentRun(
  db: Db,
  workspaceId: string,
  runId: string,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [run] = await tx
      .delete(t.agentRuns)
      .where(and(eq(t.agentRuns.id, runId), eq(t.agentRuns.workspaceId, workspaceId)))
      .returning({
        status: t.agentRuns.status,
        workspaceId: t.agentRuns.workspaceId,
        multiAgentRunId: t.agentRuns.multiAgentRunId,
      });
    await tx
      .delete(t.reviews)
      .where(and(eq(t.reviews.runId, runId), eq(t.reviews.workspaceId, workspaceId)));
    // Deleting an ended run is not the end of an agent (after a restart it stays unknown).
    if (run?.status === 'running') await finishParent(tx, run);
    return run !== undefined;
  });
}

/** Mark a still-running run as cancelled (no-op if it already finished).
 *  Workspace-scoped: a run from another workspace is never touched. */
export async function cancelRunIfRunning(
  db: Db,
  workspaceId: string,
  runId: string,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [run] = await tx
      .update(t.agentRuns)
      .set({
        status: 'cancelled',
        // The values the executor saves for a cancelled run: it cannot add them later.
        durationMs: sql`(extract(epoch from clock_timestamp() - ${t.agentRuns.ranAt}) * 1000)::int`,
        tokensIn: 0,
        tokensOut: 0,
        findingsCount: 0,
        grounding: '0/0 passed',
        error: 'Cancelled by user',
      })
      .where(
        and(
          eq(t.agentRuns.id, runId),
          eq(t.agentRuns.workspaceId, workspaceId),
          eq(t.agentRuns.status, 'running'),
        ),
      )
      .returning({
        workspaceId: t.agentRuns.workspaceId,
        multiAgentRunId: t.agentRuns.multiAgentRunId,
      });
    if (!run) return false;
    await finishParent(tx, run);
    return true;
  });
}

/** A run's status, scoped to the workspace; undefined when it isn't there. */
export async function getRunStatus(
  db: Db,
  workspaceId: string,
  runId: string,
): Promise<string | null | undefined> {
  const [row] = await db
    .select({ status: t.agentRuns.status })
    .from(t.agentRuns)
    .where(and(eq(t.agentRuns.id, runId), eq(t.agentRuns.workspaceId, workspaceId)));
  return row ? row.status : undefined;
}

/** On boot: any run still 'running' is orphaned (its process died / restarted),
 *  so mark it failed. Prevents permanently stuck "running" runs in the UI. */
export async function reapStaleRunningRuns(db: Db): Promise<number> {
  const rows = await db
    .update(t.agentRuns)
    .set({ status: 'failed' })
    .where(eq(t.agentRuns.status, 'running'))
    .returning({ id: t.agentRuns.id });
  return rows.length;
}

// ---- observability: agent_runs + run_traces -------------------------------

/** Create an agent_runs row in `running` state; returns its id (= the runId). */
export async function createAgentRun(
  db: Pick<Db, 'insert'>,
  values: {
    workspaceId: string;
    agentId: string | null;
    prId: string;
    provider: string | null;
    model: string | null;
    multiAgentRunId?: string;
  },
): Promise<string> {
  const [row] = await db
    .insert(t.agentRuns)
    .values({
      workspaceId: values.workspaceId,
      agentId: values.agentId,
      prId: values.prId,
      provider: values.provider,
      model: values.model,
      multiAgentRunId: values.multiAgentRunId ?? null,
      status: 'running',
      source: 'local',
    })
    .returning({ id: t.agentRuns.id });
  return row!.id;
}

/** Create a multi-agent run and one running agent run per agent: all or nothing. */
export async function createMultiAgentRun(
  db: Db,
  values: { workspaceId: string; prId: string; agents: AgentRow[] },
): Promise<{ id: string; runIds: string[] }> {
  const { workspaceId, prId, agents } = values;
  return db.transaction(async (tx) => {
    const [parent] = await tx
      .insert(t.multiAgentRuns)
      .values({ workspaceId, prId })
      .returning({ id: t.multiAgentRuns.id });
    const runIds: string[] = [];
    for (const agent of agents) {
      runIds.push(
        await createAgentRun(tx, {
          workspaceId,
          agentId: agent.id,
          prId,
          provider: agent.provider,
          model: agent.model,
          multiAgentRunId: parent!.id,
        }),
      );
    }
    return { id: parent!.id, runIds };
  });
}

/** Save the commit whose code the agents of this launch review. */
export async function saveReviewedCommit(
  db: Db,
  workspaceId: string,
  multiAgentRunId: string,
  sha: string,
): Promise<void> {
  await db
    .update(t.multiAgentRuns)
    .set({ commitSha: sha })
    .where(
      and(eq(t.multiAgentRuns.id, multiAgentRunId), eq(t.multiAgentRuns.workspaceId, workspaceId)),
    );
}

/**
 * Save the end of the multi-agent run if its last agent run has just ended. Call it
 * in the transaction that ended an agent run, after that run's row was written (lock
 * order: run, then parent). Two runs ending together wait here for each other, and
 * the second statement then sees what the first one committed.
 */
async function finishParent(
  tx: Tx,
  { workspaceId, multiAgentRunId }: { workspaceId: string; multiAgentRunId: string | null },
): Promise<void> {
  if (!multiAgentRunId) return;
  const thisParent = and(
    eq(t.multiAgentRuns.id, multiAgentRunId),
    eq(t.multiAgentRuns.workspaceId, workspaceId),
  );
  const [parent] = await tx
    .select({ finishedAt: t.multiAgentRuns.finishedAt })
    .from(t.multiAgentRuns)
    .where(thisParent)
    .for('update');
  if (!parent || parent.finishedAt) return;
  const running = await tx
    .select({ id: t.agentRuns.id })
    .from(t.agentRuns)
    .where(
      and(
        eq(t.agentRuns.workspaceId, workspaceId),
        eq(t.agentRuns.multiAgentRunId, multiAgentRunId),
        eq(t.agentRuns.status, 'running'),
      ),
    )
    .limit(1);
  if (running.length > 0) return;
  await tx
    .update(t.multiAgentRuns)
    // Not now(): that is the start of the transaction, before the wait for the locks.
    .set({ finishedAt: sql`clock_timestamp()` })
    .where(thisParent);
}

export interface AgentRunValues {
  status: 'done' | 'failed' | 'cancelled';
  durationMs: number;
  tokensIn: number;
  tokensOut: number;
  /** USD; null/omitted when unknown (failed/cancelled run, unpriced model). */
  costUsd?: number | null;
  /** True when costUsd is a price-table estimate rather than the billed amount. */
  costEstimated?: boolean;
  findingsCount: number;
  grounding: string;
  /** Review score (0-100); null on failed/cancelled runs. */
  score?: number | null;
  /** Findings that tripped the agent's gate; 0 on failed/cancelled runs. */
  blockers?: number | null;
  /** Failure reason (status='failed') / cancellation note. Null clears it. */
  error?: string | null;
}

/** What a `done` run saves together with its status. */
export interface AgentRunResult {
  review: Omit<NewReview, 'runId'>;
  findings: Finding[];
  /** The PR head the run reviewed (PR-list freshness). */
  headSha: string;
}

export interface CompletedAgentRun {
  /** Null when no result was given (failed or cancelled run). */
  review: ReviewRow | null;
  findings: FindingRow[];
}

/**
 * End a running agent run and save its result, all in one transaction. Null and no
 * change at all when the run is no longer running (cancelled, deleted or ended).
 */
export async function completeAgentRun(
  db: Db,
  runId: string,
  values: AgentRunValues,
  result?: AgentRunResult,
): Promise<CompletedAgentRun | null> {
  return db.transaction(async (tx) => {
    const [run] = await tx
      .update(t.agentRuns)
      .set({
        status: values.status,
        durationMs: values.durationMs,
        tokensIn: values.tokensIn,
        tokensOut: values.tokensOut,
        costUsd: values.costUsd ?? null,
        costEstimated: values.costEstimated ?? false,
        findingsCount: values.findingsCount,
        grounding: values.grounding,
        score: values.score ?? null,
        blockers: values.blockers ?? null,
        error: values.error ?? null,
      })
      .where(and(eq(t.agentRuns.id, runId), eq(t.agentRuns.status, 'running')))
      .returning({
        workspaceId: t.agentRuns.workspaceId,
        multiAgentRunId: t.agentRuns.multiAgentRunId,
      });
    if (!run) return null;

    let review: ReviewRow | null = null;
    let findings: FindingRow[] = [];
    if (result) {
      review = await insertReview(tx, { ...result.review, runId });
      findings = await insertFindings(tx, review.id, result.findings);
      await markReviewed(tx, result.review.prId, result.headSha);
    }
    await finishParent(tx, run);
    return { review, findings };
  });
}

/** Record the skills a run sends to the model, whatever its status is by now. */
export async function saveRunSkills(
  db: Db,
  workspaceId: string,
  runId: string,
  skills: RunSkill[],
): Promise<void> {
  await db
    .update(t.agentRuns)
    .set({ skills })
    .where(and(eq(t.agentRuns.id, runId), eq(t.agentRuns.workspaceId, workspaceId)));
}

/** Persist the WHOLE run log as ONE document. PK = runId → agent_runs. */
export async function saveRunTrace(db: Db, runId: string, trace: RunTrace): Promise<void> {
  await db
    .insert(t.runTraces)
    .values({ runId, trace })
    .onConflictDoUpdate({ target: t.runTraces.runId, set: { trace } });
}

/** The run's trace, only when the run belongs to the workspace. */
export async function getRunTrace(
  db: Db,
  workspaceId: string,
  runId: string,
): Promise<RunTrace | undefined> {
  const [row] = await db
    .select({ trace: t.runTraces.trace })
    .from(t.runTraces)
    .innerJoin(t.agentRuns, eq(t.agentRuns.id, t.runTraces.runId))
    .where(and(eq(t.runTraces.runId, runId), eq(t.agentRuns.workspaceId, workspaceId)));
  return row ? (row.trace as RunTrace) : undefined;
}
