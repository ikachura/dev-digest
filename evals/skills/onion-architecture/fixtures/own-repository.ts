// server/src/modules/agent-performance/service.ts
import type { AgentPerf } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { buildAgentPerf, resolvePeriod, type PeriodRequest } from './performance.domain.js';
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
}
