import type { SmartDiff } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import { SmartDiffRepository } from './repository.js';
import { buildSmartDiff, latestReviewIds } from './smart-diff.domain.js';

/**
 * Smart Diff: the PR's files grouped by role, with the lines of the active
 * findings of the latest review per agent. Pure DB reads — no LLM, no GitHub.
 */
export class SmartDiffService {
  private repo: SmartDiffRepository;

  constructor(container: Container) {
    this.repo = new SmartDiffRepository(container.db);
  }

  async get(workspaceId: string, prId: string): Promise<SmartDiff> {
    const pr = await this.repo.pullInWorkspace(workspaceId, prId);
    if (!pr) throw new NotFoundError('Pull request not found');
    const files = await this.repo.listFiles(prId);
    const reviews = await this.repo.listReviewRefs(workspaceId, prId);
    const findings = await this.repo.listFindings(latestReviewIds(reviews));
    return buildSmartDiff(files, findings);
  }
}
