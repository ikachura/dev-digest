import { and, asc, count, eq, isNotNull } from 'drizzle-orm';
import type { EvalCase, EvalCaseInput, PullEvalCases } from '@devdigest/shared';
import type { Db } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { DraftSource } from '../draft.domain.js';

type CaseRow = typeof t.evalCases.$inferSelect;
type CaseValues = Omit<EvalCaseInput, 'finding_id'>;

/** Also used for the cases that a launch reads. */
export function toEvalCase(row: CaseRow): EvalCase {
  return {
    id: row.id,
    agent_id: row.agentId,
    finding_id: row.findingId,
    name: row.name,
    input_diff: row.inputDiff,
    input_meta: row.inputMeta ?? { title: null, description: null },
    expected_output: row.expectedOutput ?? [],
    notes: row.notes,
  };
}

const toColumns = (values: CaseValues) => ({
  name: values.name,
  inputDiff: values.input_diff,
  inputMeta: values.input_meta,
  expectedOutput: values.expected_output,
  notes: values.notes ?? null,
});

/** Eval cases and what a case is made from. Workspace scoped throughout. */
export class EvalCasesRepository {
  constructor(private db: Db) {}

  async get(workspaceId: string, id: string): Promise<EvalCase | undefined> {
    const [row] = await this.db.select().from(t.evalCases).where(thisCase(workspaceId, id));
    return row && toEvalCase(row);
  }

  async findingExists(workspaceId: string, findingId: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: t.findings.id })
      .from(t.findings)
      .innerJoin(t.reviews, eq(t.reviews.id, t.findings.reviewId))
      .where(and(eq(t.findings.id, findingId), eq(t.reviews.workspaceId, workspaceId)));
    return rows.length > 0;
  }

  async caseIdOfFinding(workspaceId: string, findingId: string): Promise<string | undefined> {
    const [row] = await this.db
      .select({ id: t.evalCases.id })
      .from(t.evalCases)
      .where(and(eq(t.evalCases.findingId, findingId), eq(t.evalCases.workspaceId, workspaceId)));
    return row?.id;
  }

  async draftSource(workspaceId: string, findingId: string): Promise<DraftSource | undefined> {
    const [row] = await this.db
      .select({
        finding: t.findings,
        prId: t.pullRequests.id,
        title: t.pullRequests.title,
        body: t.pullRequests.body,
        agentId: t.agents.id,
        caseId: t.evalCases.id,
      })
      .from(t.findings)
      .innerJoin(t.reviews, eq(t.reviews.id, t.findings.reviewId))
      .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.reviews.prId))
      // reviews.agent_id has no foreign key, so the agent may be gone.
      .leftJoin(
        t.agents,
        and(eq(t.agents.id, t.reviews.agentId), eq(t.agents.workspaceId, workspaceId)),
      )
      .leftJoin(t.evalCases, eq(t.evalCases.findingId, t.findings.id))
      .where(and(eq(t.findings.id, findingId), eq(t.reviews.workspaceId, workspaceId)));
    if (!row) return undefined;
    const [file] = await this.db
      .select({ patch: t.prFiles.patch })
      .from(t.prFiles)
      .where(
        and(
          eq(t.prFiles.prId, row.prId),
          eq(t.prFiles.path, row.finding.file),
          isNotNull(t.prFiles.patch),
        ),
      )
      .limit(1);
    return {
      finding: row.finding,
      pull: { title: row.title, body: row.body },
      patch: file?.patch ?? null,
      agentId: row.agentId,
      caseId: row.caseId,
    };
  }

  /** The findings of a pull request that have a case; undefined for an unknown pull request. */
  async ofPull(workspaceId: string, prId: string): Promise<PullEvalCases | undefined> {
    const [pull] = await this.db
      .select({ id: t.pullRequests.id })
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.id, prId), eq(t.pullRequests.workspaceId, workspaceId)));
    if (!pull) return undefined;
    return this.db
      .select({ finding_id: t.findings.id, case_id: t.evalCases.id })
      .from(t.evalCases)
      .innerJoin(t.findings, eq(t.findings.id, t.evalCases.findingId))
      .innerJoin(t.reviews, eq(t.reviews.id, t.findings.reviewId))
      .where(and(eq(t.reviews.prId, prId), eq(t.evalCases.workspaceId, workspaceId)))
      .orderBy(asc(t.evalCases.createdAt), asc(t.evalCases.id));
  }

  /** Two saves for one agent wait for each other, so together they cannot pass the limit. */
  async create(
    workspaceId: string,
    agentId: string,
    values: CaseValues & { findingId: string | null },
    limit: number,
  ): Promise<EvalCase | 'no_agent' | 'limit'> {
    return this.db.transaction(async (tx) => {
      const [agent] = await tx
        .select({ id: t.agents.id })
        .from(t.agents)
        .where(and(eq(t.agents.id, agentId), eq(t.agents.workspaceId, workspaceId)))
        // The weaker lock: a launch may still refer to the agent.
        .for('no key update');
      if (!agent) return 'no_agent';
      const [cases] = await tx
        .select({ n: count() })
        .from(t.evalCases)
        .where(eq(t.evalCases.agentId, agentId));
      if (cases!.n >= limit) return 'limit';
      const [row] = await tx
        .insert(t.evalCases)
        .values({ workspaceId, agentId, findingId: values.findingId, ...toColumns(values) })
        .returning();
      return toEvalCase(row!);
    });
  }

  async update(
    workspaceId: string,
    id: string,
    values: CaseValues,
  ): Promise<EvalCase | undefined> {
    const [row] = await this.db
      .update(t.evalCases)
      .set(toColumns(values))
      .where(thisCase(workspaceId, id))
      .returning();
    return row && toEvalCase(row);
  }

  async delete(workspaceId: string, id: string): Promise<EvalCase | undefined> {
    const [row] = await this.db
      .delete(t.evalCases)
      .where(thisCase(workspaceId, id))
      .returning();
    return row && toEvalCase(row);
  }
}

const thisCase = (workspaceId: string, id: string) =>
  and(eq(t.evalCases.id, id), eq(t.evalCases.workspaceId, workspaceId));
