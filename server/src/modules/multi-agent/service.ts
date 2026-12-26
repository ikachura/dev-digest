import type { AgentRunEstimate, LatestMultiAgentRun, MultiAgentRun } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import { MultiAgentRepository } from './repository.js';
import { buildMultiAgentRun } from './result.domain.js';

/** Results of multi-agent runs and estimates. Pure DB reads: no LLM, no GitHub. */
export class MultiAgentService {
  private repo: MultiAgentRepository;

  constructor(container: Container) {
    this.repo = new MultiAgentRepository(container.db);
  }

  async run(workspaceId: string, id: string): Promise<MultiAgentRun> {
    const saved = await this.repo.readRun(workspaceId, id);
    const run = saved && buildMultiAgentRun(saved.parent, saved.runs);
    if (!run) throw new NotFoundError('Multi-agent run not found');
    return run;
  }

  async latest(
    workspaceId: string,
    of: { repoId: string } | { prId: string },
  ): Promise<LatestMultiAgentRun> {
    return { id: await this.repo.latestRunId(workspaceId, of) };
  }

  estimates(workspaceId: string): Promise<AgentRunEstimate[]> {
    return this.repo.runEstimates(workspaceId);
  }
}
