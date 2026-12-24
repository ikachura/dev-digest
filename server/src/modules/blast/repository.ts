import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';

/**
 * Blast radius data-access: read-only. Workspace scoping happens on the PR
 * (`pullInWorkspace`); `listFilePaths` takes an id that was already scoped.
 */
export class BlastRepository {
  constructor(private db: Db) {}

  async pullInWorkspace(
    workspaceId: string,
    prId: string,
  ): Promise<{ id: string; repoId: string } | undefined> {
    const [row] = await this.db
      .select({ id: t.pullRequests.id, repoId: t.pullRequests.repoId })
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    return row;
  }

  /** What GitHub needs to find the pull request: repo owner/name and PR number. */
  async pullRefInWorkspace(
    workspaceId: string,
    prId: string,
  ): Promise<{ number: number; owner: string; name: string } | undefined> {
    const [row] = await this.db
      .select({ number: t.pullRequests.number, owner: t.repos.owner, name: t.repos.name })
      .from(t.pullRequests)
      .innerJoin(t.repos, eq(t.repos.id, t.pullRequests.repoId))
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    return row;
  }

  /** Distinct: two concurrent PR refreshes can store the same file twice. */
  async listFilePaths(prId: string): Promise<string[]> {
    const rows = await this.db
      .selectDistinct({ path: t.prFiles.path })
      .from(t.prFiles)
      .where(eq(t.prFiles.prId, prId));
    return rows.map((r) => r.path);
  }
}
