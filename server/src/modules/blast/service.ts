import type { BlastRadius } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import { buildBlastRadius, noFilesBlastRadius } from './blast.domain.js';
import { BlastRepository } from './repository.js';

/**
 * Blast radius: what else in the repo depends on the symbols of the PR's files.
 * Reads the ready repo-intel index only — no clone parsing, no LLM, no GitHub.
 */
export class BlastService {
  private repo: BlastRepository;

  constructor(private container: Container) {
    this.repo = new BlastRepository(container.db);
  }

  async get(workspaceId: string, prId: string): Promise<BlastRadius> {
    const pr = await this.repo.pullInWorkspace(workspaceId, prId);
    if (!pr) throw new NotFoundError('Pull request not found');
    const paths = await this.repo.listFilePaths(prId);
    if (paths.length === 0) return noFilesBlastRadius();
    const result = await this.container.repoIntel.getBlastRadius(pr.repoId, paths, {
      indexOnly: true,
    });
    return buildBlastRadius(paths.length, result);
  }
}
