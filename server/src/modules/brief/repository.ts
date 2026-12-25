import { and, asc, eq } from 'drizzle-orm';
import { PrBrief } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { BriefFile } from './known-lines.domain.js';

/**
 * Data access of the PR brief: one row per pull request. `pr_brief` and `pr_files`
 * have no workspace, so the other methods take only an id returned by `getPull`.
 */

export interface PullForBrief {
  id: string;
  repoId: string;
  repoFullName: string;
  number: number;
  title: string;
  body: string | null;
  headSha: string;
  /** All changed files on GitHub; at most 100 of them are stored. */
  filesCount: number;
}

export class BriefRepository {
  constructor(private db: Db) {}

  async getPull(workspaceId: string, prId: string): Promise<PullForBrief | undefined> {
    const [row] = await this.db
      .select({
        id: t.pullRequests.id,
        repoId: t.pullRequests.repoId,
        repoFullName: t.repos.fullName,
        number: t.pullRequests.number,
        title: t.pullRequests.title,
        body: t.pullRequests.body,
        headSha: t.pullRequests.headSha,
        filesCount: t.pullRequests.filesCount,
      })
      .from(t.pullRequests)
      .innerJoin(t.repos, eq(t.repos.id, t.pullRequests.repoId))
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    return row;
  }

  /** Every stored row: two refreshes at once can store a file twice. */
  async listFiles(prId: string): Promise<BriefFile[]> {
    return this.db
      .select({
        path: t.prFiles.path,
        additions: t.prFiles.additions,
        deletions: t.prFiles.deletions,
        patch: t.prFiles.patch,
      })
      .from(t.prFiles)
      .where(eq(t.prFiles.prId, prId))
      .orderBy(asc(t.prFiles.path), asc(t.prFiles.id));
  }

  /** The saved brief; a row in another format counts as none. */
  async getBrief(prId: string): Promise<PrBrief | null> {
    const [row] = await this.db.select().from(t.prBrief).where(eq(t.prBrief.prId, prId));
    const brief = PrBrief.safeParse(row?.json);
    return brief.success ? brief.data : null;
  }

  async saveBrief(prId: string, brief: PrBrief): Promise<void> {
    await this.db
      .insert(t.prBrief)
      .values({ prId, json: brief })
      .onConflictDoUpdate({ target: t.prBrief.prId, set: { json: brief } });
  }
}
