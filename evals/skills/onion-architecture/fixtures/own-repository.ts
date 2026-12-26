// server/src/modules/agent-performance/service.ts
import type { AgentPerf, AgentStats } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import { buildAgentPerf, buildAgentStats, resolvePeriod, type PeriodRequest } from './performance.domain.js';
import { AgentPerformanceRepository } from './repository.js';

export class AgentPerformanceService {
  private repo: AgentPerformanceRepository;

  constructor(container: Container) {
    this.repo = new AgentPerformanceRepository(container.db);
  }

  async performance(workspaceId: string, request: PeriodRequest): Promise<AgentPerf> {
    const period = resolvePeriod(request, new Date());
    return buildAgentPerf({ period, ...(await this.repo.readWorkspace(workspaceId, period)) });
  }

  async stats(workspaceId: string, agentId: string, request: PeriodRequest): Promise<AgentStats> {
    const period = resolvePeriod(request, new Date());
    const data = await this.repo.readAgent(workspaceId, agentId, period);
    if (!data) throw new NotFoundError('Agent not found');
    return buildAgentStats({ period, ...data });
  }
}
