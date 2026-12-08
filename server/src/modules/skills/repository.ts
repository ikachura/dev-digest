import { and, asc, count, desc, eq, ne, sql, type SQL } from 'drizzle-orm';
import type { Skill, SkillSource, SkillType, SkillVersion } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { INITIAL_SKILL_VERSION } from './constants.js';

/**
 * Skills data-access. Owns the `skills` and `skill_versions` tables
 * (workspace-scoped). The agent side of `agent_skills` (link / reorder) stays in
 * the agents repository; here it is only counted.
 */

type SkillRow = typeof t.skills.$inferSelect;

export interface InsertSkill {
  workspaceId: string;
  name: string;
  description: string;
  type: SkillType;
  source: SkillSource;
  body: string;
  enabled: boolean;
  evidenceFiles?: string[] | null;
}

export interface UpdateSkill {
  name?: string;
  description?: string;
  type?: SkillType;
  body?: string;
  enabled?: boolean;
}

/** Map a persisted skill row to the public `Skill` DTO. */
function toSkillDto(row: SkillRow, agentCount?: number): Skill {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    type: row.type as SkillType,
    source: row.source as SkillSource,
    body: row.body,
    enabled: row.enabled,
    version: row.version,
    evidence_files: row.evidenceFiles ?? null,
    ...(agentCount !== undefined ? { agent_count: agentCount } : {}),
  };
}

export class SkillsRepository {
  constructor(private db: Db) {}

  /**
   * Skills with their linked-agent count, in ONE grouped query
   * (skills LEFT JOIN agent_skills GROUP BY skills.id).
   */
  private async selectWithCounts(where: SQL | undefined): Promise<Skill[]> {
    const rows = await this.db
      .select({ skill: t.skills, n: count(t.agentSkills.agentId) })
      .from(t.skills)
      .leftJoin(t.agentSkills, eq(t.agentSkills.skillId, t.skills.id))
      .where(where)
      .groupBy(t.skills.id)
      .orderBy(asc(t.skills.name), asc(t.skills.id));
    return rows.map((r) => toSkillDto(r.skill, Number(r.n)));
  }

  /** All skills of a workspace (with `agent_count`), sorted by name (id breaks ties). */
  async list(workspaceId: string): Promise<Skill[]> {
    return this.selectWithCounts(eq(t.skills.workspaceId, workspaceId));
  }

  /** One skill (with `agent_count`), or undefined if absent / another workspace. */
  async get(workspaceId: string, id: string): Promise<Skill | undefined> {
    const [skill] = await this.selectWithCounts(
      and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, id)),
    );
    return skill;
  }

  /** Raw row lookup (workspace-scoped) for update decisions. */
  async getBody(workspaceId: string, id: string): Promise<{ body: string } | undefined> {
    const [row] = await this.db
      .select({ body: t.skills.body })
      .from(t.skills)
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, id)));
    return row;
  }

  /** True when another skill of the workspace already uses `name`. */
  async nameTaken(workspaceId: string, name: string, exceptId?: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: t.skills.id })
      .from(t.skills)
      .where(
        and(
          eq(t.skills.workspaceId, workspaceId),
          eq(t.skills.name, name),
          exceptId ? ne(t.skills.id, exceptId) : undefined,
        ),
      )
      .limit(1);
    return !!row;
  }

  /** Insert a skill at version 1 AND its v1 body snapshot, atomically. */
  async insert(values: InsertSkill): Promise<Skill> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(t.skills)
        .values({ ...values, version: INITIAL_SKILL_VERSION })
        .returning();
      await tx
        .insert(t.skillVersions)
        .values({ skillId: row!.id, version: INITIAL_SKILL_VERSION, body: row!.body });
      return toSkillDto(row!, 0);
    });
  }

  /**
   * Apply a patch. With `bumpVersion`, `version` is incremented in SQL and the new
   * body is snapshotted into skill_versions in the same transaction. Returns the
   * updated row id, or undefined if no such skill in the workspace.
   */
  async update(
    workspaceId: string,
    id: string,
    patch: UpdateSkill,
    bumpVersion: boolean,
  ): Promise<string | undefined> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(t.skills)
        .set({
          ...(patch.name !== undefined ? { name: patch.name } : {}),
          ...(patch.description !== undefined ? { description: patch.description } : {}),
          ...(patch.type !== undefined ? { type: patch.type } : {}),
          ...(patch.body !== undefined ? { body: patch.body } : {}),
          ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
          ...(bumpVersion ? { version: sql`${t.skills.version} + 1` } : {}),
        })
        .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, id)))
        .returning();
      if (!row) return undefined;
      if (bumpVersion) {
        await tx
          .insert(t.skillVersions)
          .values({ skillId: row.id, version: row.version, body: row.body });
      }
      return row.id;
    });
  }

  /** Delete a skill (scoped). agent_skills + skill_versions go by FK cascade. */
  async delete(workspaceId: string, id: string): Promise<boolean> {
    const rows = await this.db
      .delete(t.skills)
      .where(and(eq(t.skills.workspaceId, workspaceId), eq(t.skills.id, id)))
      .returning({ id: t.skills.id });
    return rows.length > 0;
  }

  /** Body snapshots of a skill, newest version first (caller checks tenancy). */
  async listVersions(skillId: string): Promise<SkillVersion[]> {
    const rows = await this.db
      .select()
      .from(t.skillVersions)
      .where(eq(t.skillVersions.skillId, skillId))
      .orderBy(desc(t.skillVersions.version));
    return rows.map((r) => ({
      version: r.version,
      body: r.body,
      created_at: r.createdAt.toISOString(),
    }));
  }
}
