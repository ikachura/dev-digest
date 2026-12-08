import { and, eq, inArray, max } from 'drizzle-orm';
import type { ConventionCandidate, ConventionStatus } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { DecidedConvention, GroundedCandidate } from './helpers.js';

/**
 * Conventions data-access. Owns the `conventions` table (workspace + repo
 * scoped) and reads the repo row it needs (clone path, branch, name).
 */

type ConventionRow = typeof t.conventions.$inferSelect;

export interface RepoForConventions {
  id: string;
  fullName: string;
  name: string;
  defaultBranch: string;
  clonePath: string | null;
}

function toDto(row: ConventionRow): ConventionCandidate {
  return {
    id: row.id,
    rule: row.rule,
    evidence_path: row.evidencePath ?? '',
    evidence_snippet: row.evidenceSnippet ?? '',
    confidence: row.confidence ?? 0,
    accepted: row.accepted,
    status: row.status,
    evidence_start_line: row.evidenceStartLine,
    evidence_end_line: row.evidenceEndLine,
    created_at: row.createdAt.toISOString(),
  };
}

export class ConventionsRepository {
  constructor(private db: Db) {}

  async getRepo(workspaceId: string, repoId: string): Promise<RepoForConventions | undefined> {
    const [row] = await this.db
      .select({
        id: t.repos.id,
        fullName: t.repos.fullName,
        name: t.repos.name,
        defaultBranch: t.repos.defaultBranch,
        clonePath: t.repos.clonePath,
      })
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, repoId)));
    return row;
  }

  private scope(workspaceId: string, repoId: string) {
    return and(eq(t.conventions.workspaceId, workspaceId), eq(t.conventions.repoId, repoId));
  }

  async list(workspaceId: string, repoId: string): Promise<ConventionCandidate[]> {
    const rows = await this.db
      .select()
      .from(t.conventions)
      .where(this.scope(workspaceId, repoId));
    return rows.map(toDto);
  }

  /** Time of the latest extraction run (newest candidate row), or null. */
  async lastScanAt(workspaceId: string, repoId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ at: max(t.conventions.createdAt) })
      .from(t.conventions)
      .where(this.scope(workspaceId, repoId));
    return row?.at ? new Date(row.at).toISOString() : null;
  }

  /** Conventions already decided on (accepted or rejected) — kept across re-scans. */
  async decided(workspaceId: string, repoId: string): Promise<DecidedConvention[]> {
    return this.db
      .select({
        rule: t.conventions.rule,
        evidencePath: t.conventions.evidencePath,
        startLine: t.conventions.evidenceStartLine,
        endLine: t.conventions.evidenceEndLine,
      })
      .from(t.conventions)
      .where(
        and(
          this.scope(workspaceId, repoId),
          inArray(t.conventions.status, ['accepted', 'rejected']),
        ),
      );
  }

  /**
   * Re-scan write: in ONE transaction drop the repo's pending candidates and
   * insert the new ones as pending. Accepted/rejected rows are left alone.
   */
  async replacePending(
    workspaceId: string,
    repoId: string,
    candidates: GroundedCandidate[],
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .delete(t.conventions)
        .where(and(this.scope(workspaceId, repoId), eq(t.conventions.status, 'pending')));
      if (candidates.length === 0) return;
      await tx.insert(t.conventions).values(
        candidates.map((c) => ({
          workspaceId,
          repoId,
          rule: c.rule,
          evidencePath: c.evidencePath,
          evidenceSnippet: c.evidenceSnippet,
          evidenceStartLine: c.startLine,
          evidenceEndLine: c.endLine,
          confidence: c.confidence,
          status: 'pending' as const,
          accepted: false,
        })),
      );
    });
  }

  /** Patch rule and/or status (keeping `accepted` in sync). Undefined if absent. */
  async update(
    workspaceId: string,
    repoId: string,
    id: string,
    patch: { rule?: string; status?: ConventionStatus },
  ): Promise<ConventionCandidate | undefined> {
    const [row] = await this.db
      .update(t.conventions)
      .set({
        ...(patch.rule !== undefined ? { rule: patch.rule } : {}),
        ...(patch.status !== undefined
          ? { status: patch.status, accepted: patch.status === 'accepted' }
          : {}),
      })
      .where(and(this.scope(workspaceId, repoId), eq(t.conventions.id, id)))
      .returning();
    return row ? toDto(row) : undefined;
  }

  /** The given ids that are ACCEPTED conventions of this repo. */
  async acceptedByIds(
    workspaceId: string,
    repoId: string,
    ids: string[],
  ): Promise<ConventionCandidate[]> {
    const rows = await this.db
      .select()
      .from(t.conventions)
      .where(
        and(
          this.scope(workspaceId, repoId),
          eq(t.conventions.status, 'accepted'),
          inArray(t.conventions.id, ids),
        ),
      );
    return rows.map(toDto);
  }
}
