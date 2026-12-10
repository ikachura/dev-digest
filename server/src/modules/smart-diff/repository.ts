import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { FileStat, FindingRef, ReviewRef } from './smart-diff.domain.js';

/**
 * Smart Diff data-access: read-only. Workspace scoping happens on the PR
 * (`pullInWorkspace`) and on `reviews.workspace_id`; the other methods take
 * ids that were already scoped.
 */
export class SmartDiffRepository {
  constructor(private db: Db) {}

  async pullInWorkspace(workspaceId: string, prId: string): Promise<{ id: string } | undefined> {
    const [row] = await this.db
      .select({ id: t.pullRequests.id })
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    return row;
  }

  /** No `orderBy`: the DB order is the GitHub order of the files (D6). */
  async listFiles(prId: string): Promise<FileStat[]> {
    return this.db
      .select({
        path: t.prFiles.path,
        additions: t.prFiles.additions,
        deletions: t.prFiles.deletions,
      })
      .from(t.prFiles)
      .where(eq(t.prFiles.prId, prId));
  }

  /** `kind='review'` rows only (summaries are not part of the picture). */
  async listReviewRefs(workspaceId: string, prId: string): Promise<ReviewRef[]> {
    return this.db
      .select({ id: t.reviews.id, agentId: t.reviews.agentId, createdAt: t.reviews.createdAt })
      .from(t.reviews)
      .where(
        and(
          eq(t.reviews.workspaceId, workspaceId),
          eq(t.reviews.prId, prId),
          eq(t.reviews.kind, 'review'),
        ),
      )
      .orderBy(desc(t.reviews.createdAt), desc(t.reviews.id));
  }

  async listFindings(reviewIds: string[]): Promise<FindingRef[]> {
    if (reviewIds.length === 0) return [];
    return this.db
      .select({
        file: t.findings.file,
        startLine: t.findings.startLine,
        dismissedAt: t.findings.dismissedAt,
      })
      .from(t.findings)
      .where(inArray(t.findings.reviewId, reviewIds));
  }
}
