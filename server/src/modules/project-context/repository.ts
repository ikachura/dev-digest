import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { ContextRepo, DocumentOwner } from './types.js';

const REPO_COLUMNS = {
  id: t.repos.id,
  owner: t.repos.owner,
  name: t.repos.name,
  clonePath: t.repos.clonePath,
};

/**
 * Attachments of repository documents to agents and skills: paths and order,
 * never text. Methods that take an owner or a skill id expect it to be already
 * checked against the workspace.
 */
export class ProjectContextRepository {
  constructor(private db: Db) {}

  async repoInWorkspace(workspaceId: string, repoId: string): Promise<ContextRepo | undefined> {
    const [row] = await this.db
      .select(REPO_COLUMNS)
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, repoId)));
    return row;
  }

  /** For a review run, whose PR was already resolved in its workspace. */
  async repoById(repoId: string): Promise<ContextRepo | undefined> {
    const [row] = await this.db.select(REPO_COLUMNS).from(t.repos).where(eq(t.repos.id, repoId));
    return row;
  }

  /** The owner's paths in this repository, in saved order. */
  async attachedPaths(owner: DocumentOwner, repoId: string): Promise<string[]> {
    if (owner.kind === 'skill') {
      return (await this.skillPaths([owner.id], repoId)).get(owner.id) ?? [];
    }
    const rows = await this.db
      .select({ path: t.agentDocuments.path })
      .from(t.agentDocuments)
      .where(and(eq(t.agentDocuments.agentId, owner.id), eq(t.agentDocuments.repoId, repoId)))
      .orderBy(asc(t.agentDocuments.order), asc(t.agentDocuments.path));
    return rows.map((r) => r.path);
  }

  /** Paths per skill, in saved order; a skill without documents is absent. */
  async skillPaths(skillIds: string[], repoId: string): Promise<Map<string, string[]>> {
    const bySkill = new Map<string, string[]>();
    if (skillIds.length === 0) return bySkill;
    const rows = await this.db
      .select({ skillId: t.skillDocuments.skillId, path: t.skillDocuments.path })
      .from(t.skillDocuments)
      .where(and(inArray(t.skillDocuments.skillId, skillIds), eq(t.skillDocuments.repoId, repoId)))
      .orderBy(asc(t.skillDocuments.order), asc(t.skillDocuments.path));
    for (const { skillId, path } of rows) {
      const paths = bySkill.get(skillId);
      if (paths) paths.push(path);
      else bySkill.set(skillId, [path]);
    }
    return bySkill;
  }

  /**
   * Replace the owner's paths in this repository; order = index. The owner row is
   * locked (not changed), so two saves at once run one after the other instead of
   * inserting the same path twice.
   */
  async replacePaths(owner: DocumentOwner, repoId: string, paths: string[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      if (owner.kind === 'agent') {
        const table = t.agentDocuments;
        await tx
          .select({ id: t.agents.id })
          .from(t.agents)
          .where(eq(t.agents.id, owner.id))
          .for('no key update');
        await tx.delete(table).where(and(eq(table.agentId, owner.id), eq(table.repoId, repoId)));
        if (paths.length > 0) {
          await tx
            .insert(table)
            .values(paths.map((path, order) => ({ agentId: owner.id, repoId, path, order })));
        }
        return;
      }
      const table = t.skillDocuments;
      await tx
        .select({ id: t.skills.id })
        .from(t.skills)
        .where(eq(t.skills.id, owner.id))
        .for('no key update');
      await tx.delete(table).where(and(eq(table.skillId, owner.id), eq(table.repoId, repoId)));
      if (paths.length > 0) {
        await tx
          .insert(table)
          .values(paths.map((path, order) => ({ skillId: owner.id, repoId, path, order })));
      }
    });
  }

  /** Agents that have the document attached directly. */
  async agentIdsWithDocument(workspaceId: string, repoId: string, path: string): Promise<string[]> {
    const rows = await this.db
      .select({ id: t.agents.id })
      .from(t.agentDocuments)
      .innerJoin(t.agents, eq(t.agents.id, t.agentDocuments.agentId))
      .where(
        and(
          eq(t.agents.workspaceId, workspaceId),
          eq(t.agentDocuments.repoId, repoId),
          eq(t.agentDocuments.path, path),
        ),
      );
    return rows.map((r) => r.id);
  }

  /** Skills that have the document attached. */
  async skillIdsWithDocument(workspaceId: string, repoId: string, path: string): Promise<string[]> {
    const rows = await this.db
      .select({ id: t.skills.id })
      .from(t.skillDocuments)
      .innerJoin(t.skills, eq(t.skills.id, t.skillDocuments.skillId))
      .where(
        and(
          eq(t.skills.workspaceId, workspaceId),
          eq(t.skillDocuments.repoId, repoId),
          eq(t.skillDocuments.path, path),
        ),
      );
    return rows.map((r) => r.id);
  }
}
