import { and, eq } from 'drizzle-orm';
import { Onboarding } from '@devdigest/shared';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';

/** Data access of the onboarding tour: one row per repository. */

export interface RepoForOnboarding {
  id: string;
  fullName: string;
  clonePath: string | null;
}

export class OnboardingRepository {
  constructor(private db: Db) {}

  async getRepo(workspaceId: string, repoId: string): Promise<RepoForOnboarding | undefined> {
    const [row] = await this.db
      .select({ id: t.repos.id, fullName: t.repos.fullName, clonePath: t.repos.clonePath })
      .from(t.repos)
      .where(and(eq(t.repos.workspaceId, workspaceId), eq(t.repos.id, repoId)));
    return row;
  }

  /** The saved tour; a row in another format counts as none. The caller checks the workspace. */
  async getTour(repoId: string): Promise<Onboarding | null> {
    const [row] = await this.db.select().from(t.onboarding).where(eq(t.onboarding.repoId, repoId));
    if (!row) return null;
    const tour = Onboarding.safeParse({
      ...(row.json as object),
      generated_at: row.generatedAt.toISOString(),
    });
    return tour.success ? tour.data : null;
  }

  async saveTour(repoId: string, tour: Omit<Onboarding, 'generated_at'>): Promise<void> {
    const values = { json: tour, generatedAt: new Date() };
    await this.db
      .insert(t.onboarding)
      .values({ repoId, ...values })
      .onConflictDoUpdate({ target: t.onboarding.repoId, set: values });
  }
}
