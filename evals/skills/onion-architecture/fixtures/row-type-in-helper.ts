// server/src/modules/repos/helpers.ts
import type { Repo } from '@devdigest/shared';
import * as t from '../../db/schema.js';

export function toRepoDto(row: typeof t.repos.$inferSelect): Repo {
  return {
    id: row.id,
    owner: row.owner,
    name: row.name,
    full_name: row.fullName,
    default_branch: row.defaultBranch,
    clone_path: row.clonePath,
    last_polled_at: row.lastPolledAt?.toISOString() ?? null,
  };
}
