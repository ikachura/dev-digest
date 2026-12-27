import { and, asc, eq, max, sql } from 'drizzle-orm';
import type { EvalCase, EvalConfig, EvalRunReason } from '@devdigest/shared';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { EvalRunEnd, EvalRunStore, EvalTrialEnd } from '../progress.domain.js';
import { toEvalCase } from './cases.repo.js';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

type NewRun = Pick<
  typeof t.evalRuns.$inferInsert,
  | 'kind'
  | 'agentVersion'
  | 'config'
  | 'cases'
  | 'datasetVersion'
  | 'datasetKey'
  | 'trials'
  | 'scoringVersion'
>;

/** Reads and writes of one launch, all of one agent and in one transaction. */
export class LaunchTransaction {
  constructor(
    private tx: Tx,
    private workspaceId: string,
    private agentId: string,
  ) {}

  async agent() {
    const [row] = await this.tx
      .select({
        provider: t.agents.provider,
        model: t.agents.model,
        strategy: t.agents.strategy,
        systemPrompt: t.agents.systemPrompt,
        version: t.agents.version,
      })
      .from(t.agents)
      .where(and(eq(t.agents.id, this.agentId), eq(t.agents.workspaceId, this.workspaceId)));
    return row;
  }

  /** In the order of an ordinary review. */
  async linkedSkills() {
    return this.tx
      .select({ skill: t.skills })
      .from(t.agentSkills)
      .innerJoin(t.skills, eq(t.skills.id, t.agentSkills.skillId))
      .where(
        and(eq(t.agentSkills.agentId, this.agentId), eq(t.skills.workspaceId, this.workspaceId)),
      )
      .orderBy(asc(t.agentSkills.order), asc(t.agentSkills.skillId));
  }

  /** Oldest first; with an id only that case. */
  async cases(caseId?: string): Promise<EvalCase[]> {
    const rows = await this.tx
      .select()
      .from(t.evalCases)
      .where(
        and(
          eq(t.evalCases.agentId, this.agentId),
          eq(t.evalCases.workspaceId, this.workspaceId),
          caseId ? eq(t.evalCases.id, caseId) : undefined,
        ),
      )
      .orderBy(asc(t.evalCases.createdAt), asc(t.evalCases.id));
    return rows.map(toEvalCase);
  }

  async hasRunInProgress(): Promise<boolean> {
    const rows = await this.tx
      .select({ id: t.evalRuns.id })
      .from(t.evalRuns)
      .where(and(eq(t.evalRuns.agentId, this.agentId), eq(t.evalRuns.status, 'running')))
      .limit(1);
    return rows.length > 0;
  }

  /** The version that already has this key, and the highest one of the agent. */
  async datasetVersions(key: string): Promise<{ same: number | null; highest: number | null }> {
    const [row] = await this.tx
      .select({
        same: sql<number | null>`max(${t.evalRuns.datasetVersion}) filter (where ${t.evalRuns.datasetKey} = ${key})`,
        highest: max(t.evalRuns.datasetVersion),
      })
      .from(t.evalRuns)
      .where(eq(t.evalRuns.agentId, this.agentId));
    return row!;
  }

  /** Save the run with one waiting row per trial. */
  async insertRun(run: NewRun): Promise<string> {
    const [row] = await this.tx
      .insert(t.evalRuns)
      .values({
        ...run,
        workspaceId: this.workspaceId,
        agentId: this.agentId,
        status: 'running',
      })
      .returning({ id: t.evalRuns.id });
    const runId = row!.id;
    await this.tx.insert(t.evalRunResults).values(
      run.cases.flatMap((c) =>
        Array.from({ length: run.trials }, (_, i) => ({
          runId,
          caseId: c.case_id,
          trial: i + 1,
          contentKey: c.content_key,
        })),
      ),
    );
    return runId;
  }
}

/** Eval runs and their trials. Every end of a run requires that it is still running. */
export class EvalRunsRepository implements EvalRunStore {
  constructor(private db: Db) {}

  /** All reads of a launch see one moment; an error in `work` saves nothing. */
  async launch<T>(
    workspaceId: string,
    agentId: string,
    work: (tx: LaunchTransaction) => Promise<T>,
  ): Promise<T> {
    return this.db.transaction((tx) => work(new LaunchTransaction(tx, workspaceId, agentId)), {
      isolationLevel: 'repeatable read',
    });
  }

  async get(
    workspaceId: string,
    runId: string,
  ): Promise<{ id: string; agentId: string; config: EvalConfig } | undefined> {
    const [row] = await this.db
      .select({ id: t.evalRuns.id, agentId: t.evalRuns.agentId, config: t.evalRuns.config })
      .from(t.evalRuns)
      .where(and(eq(t.evalRuns.id, runId), eq(t.evalRuns.workspaceId, workspaceId)));
    return row;
  }

  async cancel(workspaceId: string, runId: string): Promise<void> {
    await this.db
      .update(t.evalRuns)
      .set({ status: 'cancelled', reason: 'cancelled', finishedAt: sql`now()` })
      .where(
        and(
          eq(t.evalRuns.id, runId),
          eq(t.evalRuns.workspaceId, workspaceId),
          eq(t.evalRuns.status, 'running'),
        ),
      );
  }

  /** End every running run, whoever started it. Returns how many there were. */
  async failAllRunning(reason: EvalRunReason): Promise<number> {
    const rows = await this.db
      .update(t.evalRuns)
      .set({ status: 'failed', reason, finishedAt: sql`now()` })
      .where(eq(t.evalRuns.status, 'running'))
      .returning({ id: t.evalRuns.id });
    return rows.length;
  }

  // ---- for the executor, by the id of a run that it was given ---------------

  async isRunning(runId: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: t.evalRuns.id })
      .from(t.evalRuns)
      .where(and(eq(t.evalRuns.id, runId), eq(t.evalRuns.status, 'running')));
    return rows.length > 0;
  }

  async saveTrial(runId: string, trial: EvalTrialEnd): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      // Locked, so that the run cannot end between this check and the update.
      const running = await tx
        .select({ id: t.evalRuns.id })
        .from(t.evalRuns)
        .where(and(eq(t.evalRuns.id, runId), eq(t.evalRuns.status, 'running')))
        .for('update');
      if (running.length === 0) return false;
      const { caseId, trial: number, ...values } = trial;
      await tx
        .update(t.evalRunResults)
        .set(values)
        .where(
          and(
            eq(t.evalRunResults.runId, runId),
            eq(t.evalRunResults.caseId, caseId),
            eq(t.evalRunResults.trial, number),
          ),
        );
      return true;
    });
  }

  async endRun(runId: string, end: EvalRunEnd): Promise<void> {
    await this.db
      .update(t.evalRuns)
      .set({ ...end, finishedAt: sql`now()` })
      .where(and(eq(t.evalRuns.id, runId), eq(t.evalRuns.status, 'running')));
  }
}
