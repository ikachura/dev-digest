import type { PrHistory } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { ConfigError, NotFoundError } from '../../platform/errors.js';
import { HISTORY_PULLS } from './constants.js';
import { buildPrHistory, unavailablePrHistory } from './history.domain.js';
import { BlastRepository } from './repository.js';

/**
 * Prior PRs touching the same files, read from GitHub: the local DB knows only the
 * pull requests opened in DevDigest, and only the first 100 files of each. Kept apart from `BlastService`, which stays
 * index-only. A GitHub failure is a state of the answer, not an error of the page.
 */
export class PrHistoryService {
  private repo: BlastRepository;

  constructor(private container: Container) {
    this.repo = new BlastRepository(container.db);
  }

  async get(
    workspaceId: string,
    prId: string,
    onGithubError: (err: unknown) => void,
  ): Promise<PrHistory> {
    const pr = await this.repo.pullRefInWorkspace(workspaceId, prId);
    if (!pr) throw new NotFoundError('Pull request not found');
    try {
      const github = await this.container.github();
      const merged = await github.listMergedPulls(
        { owner: pr.owner, name: pr.name },
        { relativeTo: pr.number, limit: HISTORY_PULLS },
      );
      return buildPrHistory(pr.number, merged);
    } catch (err) {
      if (err instanceof ConfigError) return unavailablePrHistory('no_token');
      onGithubError(err);
      return unavailablePrHistory('github_error');
    }
  }
}
