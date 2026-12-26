// server/src/modules/reviews/service.ts
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import { AgentsRepository } from '../agents/repository.js';
import { ReviewRepository } from './repository.js';

export class ReviewsService {
  private repo: ReviewRepository;
  private agents: AgentsRepository;

  constructor(container: Container) {
    this.repo = new ReviewRepository(container.db);
    this.agents = new AgentsRepository(container.db);
  }

  async reviewsWithAgentNames(workspaceId: string, prId: string) {
    const reviews = await this.repo.listByPr(workspaceId, prId);
    if (!reviews) throw new NotFoundError('Pull request not found');
    const agents = await this.agents.list(workspaceId);
    const names = new Map(agents.map((a) => [a.id, a.name]));
    return reviews.map((r) => ({ ...r, agent_name: names.get(r.agentId) ?? null }));
  }
}
