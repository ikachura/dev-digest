import { and, asc, count, desc, eq, inArray, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import type {
  EvalCaseSnapshot,
  EvalConfig,
  EvalEstimate,
  EvalRun,
  EvalRunRecord,
  EvalScore,
} from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { LastAttempt, SavedCase, SavedTrial } from './case-state.domain.js';
import { toRunRecord, type TrialSums } from './record.domain.js';

/** The transaction handle has the query methods of `Db`. */
type Reader = Pick<Db, 'select' | 'selectDistinctOn'>;

/** One answer = one snapshot of the saved data, and nothing can be written. */
const SNAPSHOT = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const;

const AGENT = {
  id: t.agents.id,
  name: t.agents.name,
  provider: t.agents.provider,
  model: t.agents.model,
  version: t.agents.version,
  enabled: t.agents.enabled,
};

/** The id keeps the order the same when two runs have equal times. */
const NEWEST_FIRST = [desc(t.evalRuns.ranAt), desc(t.evalRuns.id)];

/** Eval runs and cases, read-only; writing them belongs to `evals`. */
export class EvalViewsRepository {
  constructor(private db: Db) {}

  /** All reads of `answer` see the same moment. */
  read<T>(workspaceId: string, answer: (reader: EvalViewsReader) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) => answer(new EvalViewsReader(tx, workspaceId)), SNAPSHOT);
  }
}

/**
 * Reads of one answer, limited to the workspace. None of them runs a query per agent, case or
 * run. Lists take only the values they need: prompts, snapshots of cases and findings can be
 * megabytes.
 */
export class EvalViewsReader {
  constructor(
    private db: Reader,
    private workspaceId: string,
  ) {}

  /** All agents with their number of cases. */
  agents() {
    return this.db
      .select({ agent: AGENT, casesTotal: count(t.evalCases.id) })
      .from(t.agents)
      .leftJoin(t.evalCases, eq(t.evalCases.agentId, t.agents.id))
      .where(eq(t.agents.workspaceId, this.workspaceId))
      .groupBy(t.agents.id)
      .orderBy(asc(t.agents.name), asc(t.agents.id));
  }

  /** The agent with everything of it that goes into a configuration. */
  async agent(id: string) {
    const [agent] = await this.db
      .select({ ...AGENT, strategy: t.agents.strategy, systemPrompt: t.agents.systemPrompt })
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, this.workspaceId), eq(t.agents.id, id)));
    if (!agent) return undefined;
    const linked = await this.db
      .select({
        skill: {
          id: t.skills.id,
          name: t.skills.name,
          body: t.skills.body,
          enabled: t.skills.enabled,
        },
      })
      .from(t.agentSkills)
      .innerJoin(t.skills, eq(t.skills.id, t.agentSkills.skillId))
      .where(and(eq(t.agentSkills.agentId, id), eq(t.skills.workspaceId, this.workspaceId)))
      .orderBy(asc(t.agentSkills.order), asc(t.agentSkills.skillId));
    return { ...agent, linked };
  }

  /** Cases of an agent, oldest first. */
  cases(agentId: string): Promise<SavedCase[]> {
    return this.selectCases(eq(t.evalCases.agentId, agentId));
  }

  async case(id: string): Promise<SavedCase | undefined> {
    const [row] = await this.selectCases(eq(t.evalCases.id, id));
    return row;
  }

  private selectCases(of: SQL): Promise<SavedCase[]> {
    return this.db
      .select({
        id: t.evalCases.id,
        agentId: t.evalCases.agentId,
        findingId: t.evalCases.findingId,
        name: t.evalCases.name,
        inputDiff: t.evalCases.inputDiff,
        inputMeta: t.evalCases.inputMeta,
        expectedOutput: t.evalCases.expectedOutput,
        notes: t.evalCases.notes,
      })
      .from(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, this.workspaceId), of))
      .orderBy(asc(t.evalCases.createdAt), asc(t.evalCases.id));
  }

  /** The subset of `ids` that was not deleted. */
  async existingCases(ids: string[]): Promise<Set<string>> {
    const rows = await this.db
      .select({ id: t.evalCases.id })
      .from(t.evalCases)
      .where(and(eq(t.evalCases.workspaceId, this.workspaceId), inArray(t.evalCases.id, ids)));
    return new Set(rows.map((r) => r.id));
  }

  /** The run of the last result of each case of the agent, or of one case (see `LastAttempt`). */
  async lastAttempts(agentId: string, caseId?: string): Promise<Map<string, LastAttempt>> {
    const perRun = this.db
      .select({
        caseId: t.evalRunResults.caseId,
        runId: t.evalRunResults.runId,
        ranAt: t.evalRuns.ranAt,
        complete: sql<boolean>`bool_and(${t.evalRunResults.status} = 'done')`.as('complete'),
      })
      .from(t.evalRunResults)
      .innerJoin(t.evalRuns, eq(t.evalRuns.id, t.evalRunResults.runId))
      .where(
        and(
          eq(t.evalRuns.workspaceId, this.workspaceId),
          eq(t.evalRuns.agentId, agentId),
          ne(t.evalRuns.status, 'running'),
          caseId ? eq(t.evalRunResults.caseId, caseId) : undefined,
        ),
      )
      .groupBy(t.evalRunResults.caseId, t.evalRunResults.runId, t.evalRuns.ranAt)
      .as('per_run');
    const last = this.db
      .selectDistinctOn([perRun.caseId], {
        caseId: perRun.caseId,
        runId: perRun.runId,
        ranAt: perRun.ranAt,
        complete: perRun.complete,
      })
      .from(perRun)
      .orderBy(perRun.caseId, desc(perRun.complete), desc(perRun.ranAt), desc(perRun.runId))
      .as('last');
    // Findings are opened only for the chosen runs, not for the whole history.
    const findings = sql`jsonb_array_length(${t.evalRunResults.findings})`;
    const rows = await this.db
      .select({
        caseId: last.caseId,
        runId: last.runId,
        ranAt: last.ranAt,
        complete: last.complete,
        contentKey: sql<string>`min(${t.evalRunResults.contentKey})`,
        passed: sql<boolean>`bool_and(coalesce(${t.evalRunResults.passed}, false))`,
        lowest: sql<number>`min(${findings})::int`,
        highest: sql<number>`max(${findings})::int`,
      })
      .from(last)
      .innerJoin(
        t.evalRunResults,
        and(eq(t.evalRunResults.runId, last.runId), eq(t.evalRunResults.caseId, last.caseId)),
      )
      .groupBy(last.caseId, last.runId, last.ranAt, last.complete);
    return new Map(
      rows.map(({ caseId: id, lowest, highest, ...row }) => [
        id,
        { ...row, got: [lowest, highest] },
      ]),
    );
  }

  /** Full runs of the agent of any status, and its run in progress of any kind; newest first. */
  runsOfAgent(agentId: string): Promise<EvalRunRecord[]> {
    return this.records(
      and(
        eq(t.evalRuns.agentId, agentId),
        or(eq(t.evalRuns.kind, 'full'), eq(t.evalRuns.status, 'running')),
      ),
    );
  }

  /** Runs of any kind, newest first. */
  runs(ids: string[]): Promise<EvalRunRecord[]> {
    return this.records(inArray(t.evalRuns.id, ids));
  }

  /** Two queries for any number of runs. */
  private async records(of: SQL | undefined): Promise<EvalRunRecord[]> {
    const rows = await this.db
      .select({
        id: t.evalRuns.id,
        agentId: t.evalRuns.agentId,
        agentName: t.agents.name,
        kind: t.evalRuns.kind,
        status: t.evalRuns.status,
        reason: t.evalRuns.reason,
        error: t.evalRuns.error,
        ranAt: t.evalRuns.ranAt,
        finishedAt: t.evalRuns.finishedAt,
        provider: sql<EvalConfig['provider']>`${t.evalRuns.config}->>'provider'`,
        model: sql<string>`${t.evalRuns.config}->>'model'`,
        agentVersion: t.evalRuns.agentVersion,
        datasetVersion: t.evalRuns.datasetVersion,
        scoringVersion: t.evalRuns.scoringVersion,
        trials: t.evalRuns.trials,
        score: sql<EvalRun | null>`${t.evalRuns.score} - 'cases'`,
      })
      .from(t.evalRuns)
      .innerJoin(t.agents, eq(t.agents.id, t.evalRuns.agentId))
      .where(and(eq(t.evalRuns.workspaceId, this.workspaceId), of))
      .orderBy(...NEWEST_FIRST);
    const sums = await this.trialSums(rows.map((r) => r.id));
    return rows.map((row) => toRunRecord(row, sums.get(row.id)));
  }

  private async trialSums(runIds: string[]): Promise<Map<string, TrialSums>> {
    const { status, costUsd, costEstimated, costIncomplete, dropped } = t.evalRunResults;
    const rows = await this.db
      .select({
        runId: t.evalRunResults.runId,
        total: count(),
        finished: sql<number>`(count(*) filter (where ${status} = 'done'))::int`,
        failed: sql<number>`(count(*) filter (where ${status} = 'failed'))::int`,
        dropped: sql<number>`coalesce(sum(jsonb_array_length(${dropped})) filter (where ${status} = 'done'), 0)::int`,
        // `sum` leaves out nulls and is null without any value: an unknown cost is not a 0.
        costUsd: sql<number | null>`sum(${costUsd})::float8`,
        costEstimated: sql<boolean>`coalesce(bool_or(${costEstimated}) filter (where ${costUsd} is not null), false)`,
        withoutCost: sql<number>`(count(*) filter (where ${costIncomplete}))::int`,
      })
      .from(t.evalRunResults)
      .where(inArray(t.evalRunResults.runId, runIds))
      .groupBy(t.evalRunResults.runId);
    return new Map(rows.map(({ runId, ...sums }) => [runId, sums]));
  }

  /** Ids of the newest full runs of all agents. */
  async newestRunIds(limit: number): Promise<string[]> {
    const rows = await this.db
      .select({ id: t.evalRuns.id })
      .from(t.evalRuns)
      .where(this.fullRuns())
      .orderBy(...NEWEST_FIRST)
      .limit(limit);
    return rows.map((r) => r.id);
  }

  /** Id of the newest full run of each agent, whatever its status is. */
  async newestRunIdByAgent(): Promise<Map<string, string>> {
    const rows = await this.db
      .selectDistinctOn([t.evalRuns.agentId], { agentId: t.evalRuns.agentId, id: t.evalRuns.id })
      .from(t.evalRuns)
      .where(this.fullRuns())
      .orderBy(t.evalRuns.agentId, ...NEWEST_FIRST);
    return new Map(rows.map((r) => [r.agentId, r.id]));
  }

  /** The last `done` full runs of each agent, at most `limit` per agent, newest first. */
  async lastDoneRuns(limit: number): Promise<{ agentId: string; id: string; recall: number | null }[]> {
    const { agentId, ranAt, id, score } = t.evalRuns;
    const ranked = this.db
      .select({
        agentId,
        id,
        recall: sql<number | null>`(${score}->>'recall')::float8`.as('recall'),
        rank: sql<number>`row_number() over (partition by ${agentId} order by ${ranAt} desc, ${id} desc)`.as(
          'rank',
        ),
      })
      .from(t.evalRuns)
      .where(and(this.fullRuns(), eq(t.evalRuns.status, 'done')))
      .as('ranked');
    return this.db
      .select({ agentId: ranked.agentId, id: ranked.id, recall: ranked.recall })
      .from(ranked)
      .where(lte(ranked.rank, limit))
      .orderBy(asc(ranked.agentId), asc(ranked.rank));
  }

  /**
   * Average known cost of a trial in the last `done` full run with the agent's present provider
   * and model, by agent. An agent without such a run or without a known cost has no entry.
   */
  async estimates(agentId?: string): Promise<Map<string, EvalEstimate>> {
    const last = this.db
      .selectDistinctOn([t.evalRuns.agentId], { agentId: t.evalRuns.agentId, id: t.evalRuns.id })
      .from(t.evalRuns)
      .innerJoin(
        t.agents,
        and(
          eq(t.agents.id, t.evalRuns.agentId),
          sql`${t.evalRuns.config}->>'provider' = ${t.agents.provider}`,
          sql`${t.evalRuns.config}->>'model' = ${t.agents.model}`,
        ),
      )
      .where(
        and(
          this.fullRuns(),
          eq(t.evalRuns.status, 'done'),
          agentId ? eq(t.evalRuns.agentId, agentId) : undefined,
        ),
      )
      .orderBy(t.evalRuns.agentId, ...NEWEST_FIRST)
      .as('last');
    const rows = await this.db
      .select({
        agentId: last.agentId,
        average: sql<number>`avg(${t.evalRunResults.costUsd})::float8`,
        estimated: sql<boolean>`bool_or(${t.evalRunResults.costEstimated})`,
      })
      .from(last)
      .innerJoin(t.evalRunResults, eq(t.evalRunResults.runId, last.id))
      // A part of an incomplete cost is not the cost of a trial.
      .where(
        and(
          sql`${t.evalRunResults.costUsd} is not null`,
          eq(t.evalRunResults.costIncomplete, false),
        ),
      )
      .groupBy(last.agentId);
    return new Map(
      rows.map((r) => [r.agentId, { avg_trial_cost_usd: r.average, estimated: r.estimated }]),
    );
  }

  /** Configuration and scored cases of a few runs, by run id. */
  async savedParts(
    runIds: string[],
  ): Promise<Map<string, { config: EvalConfig; cases: EvalScore['cases'] }>> {
    const rows = await this.db
      .select({
        id: t.evalRuns.id,
        config: t.evalRuns.config,
        cases: sql<EvalScore['cases'] | null>`${t.evalRuns.score}->'cases'`,
      })
      .from(t.evalRuns)
      .where(and(eq(t.evalRuns.workspaceId, this.workspaceId), inArray(t.evalRuns.id, runIds)));
    return new Map(rows.map((r) => [r.id, { config: r.config, cases: r.cases ?? [] }]));
  }

  /** Configuration and all cases of one run, with their diffs. */
  async snapshot(
    runId: string,
  ): Promise<{ config: EvalConfig; cases: EvalCaseSnapshot[] } | undefined> {
    const [row] = await this.db
      .select({ config: t.evalRuns.config, cases: t.evalRuns.cases })
      .from(t.evalRuns)
      .where(and(eq(t.evalRuns.workspaceId, this.workspaceId), eq(t.evalRuns.id, runId)));
    return row;
  }

  /** One case of the snapshot of a run, and its trials per case. */
  async caseSnapshot(
    runId: string,
    caseId: string,
  ): Promise<{ trials: number; snapshot: EvalCaseSnapshot | null } | undefined> {
    const [row] = await this.db
      .select({
        trials: t.evalRuns.trials,
        snapshot: sql<EvalCaseSnapshot | null>`(
          select item from jsonb_array_elements(${t.evalRuns.cases}) item
          where item->>'case_id' = ${caseId} limit 1
        )`,
      })
      .from(t.evalRuns)
      .where(and(eq(t.evalRuns.workspaceId, this.workspaceId), eq(t.evalRuns.id, runId)));
    return row;
  }

  /** Trials of a run with their findings; the run must be read from the workspace before. */
  trials(runId: string, caseId?: string): Promise<SavedTrial[]> {
    return this.db
      .select({
        caseId: t.evalRunResults.caseId,
        trial: t.evalRunResults.trial,
        status: t.evalRunResults.status,
        findings: t.evalRunResults.findings,
        dropped: t.evalRunResults.dropped,
        error: t.evalRunResults.error,
        durationMs: t.evalRunResults.durationMs,
        costUsd: t.evalRunResults.costUsd,
        costEstimated: t.evalRunResults.costEstimated,
        costIncomplete: t.evalRunResults.costIncomplete,
      })
      .from(t.evalRunResults)
      .where(
        and(
          eq(t.evalRunResults.runId, runId),
          caseId ? eq(t.evalRunResults.caseId, caseId) : undefined,
        ),
      );
  }

  private fullRuns() {
    return and(eq(t.evalRuns.workspaceId, this.workspaceId), eq(t.evalRuns.kind, 'full'));
  }
}
