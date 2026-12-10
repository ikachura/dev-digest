import { and, asc, eq, sql } from 'drizzle-orm';
import type { Intent, PrIntentRecord } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';

/**
 * Intent data-access. The ONLY owner of the `pr_intent` table (D13). The table
 * has no workspace column, so workspace scoping happens on the PR: callers load
 * the PR with `getPullForIntent(workspaceId, prId)` first (join on
 * `pull_requests.workspace_id`) and use the other methods only with that id.
 */

type PrIntentRow = typeof t.prIntent.$inferSelect;

/** The PR + repo fields the intent compute needs. */
export interface PullForIntent {
  id: string;
  repoId: string;
  number: number;
  title: string;
  body: string | null;
  branch: string;
  headSha: string;
  owner: string;
  name: string;
  clonePath: string | null;
}

export interface PullFileForIntent {
  path: string;
  additions: number;
  deletions: number;
  patch: string | null;
}

/** A cached intent row as the service sees it: the API record + its cache key. */
export type CachedIntent = PrIntentRecord & { input_hash: string | null };

/** What a compute writes (the gated intent + generation metadata + cache key). */
export interface IntentUpsert extends Intent {
  model: string | null;
  provider: string | null;
  tokens_in: number | null;
  tokens_out: number | null;
  cost_usd: number | null;
  cost_estimated: boolean;
  input_hash: string;
}

function toRecord(row: PrIntentRow): CachedIntent {
  return {
    pr_id: row.prId,
    intent: row.intent,
    in_scope: row.inScope,
    out_of_scope: row.outOfScope,
    basis: row.basis,
    confidence: row.confidence,
    risk_areas: row.riskAreas,
    unexplained_files: row.unexplainedFiles,
    sources: row.sources,
    model: row.model,
    provider: row.provider,
    tokens_in: row.tokensIn,
    tokens_out: row.tokensOut,
    cost_usd: row.costUsd,
    cost_estimated: row.costEstimated,
    generated_at: row.generatedAt ? row.generatedAt.toISOString() : null,
    input_hash: row.inputHash,
  };
}

export class IntentRepository {
  constructor(private db: Db) {}

  /** The PR (+ its repo) when it belongs to `workspaceId`; undefined otherwise. */
  async getPullForIntent(workspaceId: string, prId: string): Promise<PullForIntent | undefined> {
    const [row] = await this.db
      .select({
        id: t.pullRequests.id,
        repoId: t.pullRequests.repoId,
        number: t.pullRequests.number,
        title: t.pullRequests.title,
        body: t.pullRequests.body,
        branch: t.pullRequests.branch,
        headSha: t.pullRequests.headSha,
        owner: t.repos.owner,
        name: t.repos.name,
        clonePath: t.repos.clonePath,
      })
      .from(t.pullRequests)
      .innerJoin(t.repos, eq(t.repos.id, t.pullRequests.repoId))
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    return row;
  }

  /** Changed files of the PR (call only with an id returned by `getPullForIntent`). */
  async listFiles(prId: string): Promise<PullFileForIntent[]> {
    return this.db
      .select({
        path: t.prFiles.path,
        additions: t.prFiles.additions,
        deletions: t.prFiles.deletions,
        patch: t.prFiles.patch,
      })
      .from(t.prFiles)
      .where(eq(t.prFiles.prId, prId))
      .orderBy(asc(t.prFiles.path));
  }

  /** Commit messages of the PR, oldest first (call only with a scoped id). */
  async listCommitMessages(prId: string): Promise<string[]> {
    const rows = await this.db
      .select({ message: t.prCommits.message })
      .from(t.prCommits)
      .where(eq(t.prCommits.prId, prId))
      .orderBy(sql`${t.prCommits.committedAt} asc nulls last`, asc(t.prCommits.id));
    return rows.map((r) => r.message);
  }

  /** The cached intent of the PR (call only with a scoped id). */
  async get(prId: string): Promise<CachedIntent | undefined> {
    const [row] = await this.db.select().from(t.prIntent).where(eq(t.prIntent.prId, prId));
    return row ? toRecord(row) : undefined;
  }

  /** Insert or replace the PR's intent; `generated_at` is set to now. */
  async upsert(prId: string, rec: IntentUpsert): Promise<CachedIntent> {
    const values = {
      intent: rec.intent,
      inScope: rec.in_scope,
      outOfScope: rec.out_of_scope,
      basis: rec.basis ?? null,
      confidence: rec.confidence ?? null,
      riskAreas: rec.risk_areas ?? [],
      sources: rec.sources ?? [],
      unexplainedFiles: rec.unexplained_files ?? [],
      inputHash: rec.input_hash,
      model: rec.model,
      provider: rec.provider,
      tokensIn: rec.tokens_in,
      tokensOut: rec.tokens_out,
      costUsd: rec.cost_usd,
      costEstimated: rec.cost_estimated,
      generatedAt: new Date(),
    };
    const [row] = await this.db
      .insert(t.prIntent)
      .values({ prId, ...values })
      .onConflictDoUpdate({ target: t.prIntent.prId, set: values })
      .returning();
    return toRecord(row!);
  }
}
