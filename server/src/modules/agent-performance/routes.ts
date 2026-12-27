import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { AgentPerf, AgentStats } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { PeriodQuery } from '../_shared/period.js';
import { IdParams } from '../_shared/schemas.js';
import { AgentPerformanceService } from './service.js';

/**
 * Agent performance (SPEC-06), workspace scoped, reads saved runs only.
 *   GET /agents/performance → AgentPerf (all agents)
 *   GET /agents/:id/stats   → AgentStats (one agent; unknown → 404)
 * Query of both: `PeriodQuery`, nothing = 30 days; an invalid one → 422.
 */
export default async function agentPerformanceRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new AgentPerformanceService(app.container);

  app.get('/agents/performance', { schema: { querystring: PeriodQuery } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return AgentPerf.parse(await service.performance(workspaceId, req.query));
  });

  app.get(
    '/agents/:id/stats',
    { schema: { params: IdParams, querystring: PeriodQuery } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return AgentStats.parse(await service.stats(workspaceId, req.params.id, req.query));
    },
  );
}
