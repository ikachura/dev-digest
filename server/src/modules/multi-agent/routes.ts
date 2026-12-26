import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AgentRunEstimate, LatestMultiAgentRun, MultiAgentRun } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { MultiAgentService } from './service.js';

const Estimates = z.array(AgentRunEstimate);

/**
 * Multi-Agent Review (SPEC-08), workspace scoped, reads saved runs only.
 *   GET /multi-agent-runs/:id              → MultiAgentRun (unknown, or no agent run left → 404)
 *   GET /repos/:id/multi-agent-runs/latest → LatestMultiAgentRun (`id: null` if none)
 *   GET /pulls/:id/multi-agent-runs/latest → LatestMultiAgentRun
 *   GET /agents/run-estimates              → AgentRunEstimate[]
 * The launch is `POST /pulls/:id/review` with `agentIds` (module `reviews`).
 */
export default async function multiAgentRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new MultiAgentService(app.container);

  app.get('/multi-agent-runs/:id', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return MultiAgentRun.parse(await service.run(workspaceId, req.params.id));
  });

  app.get('/repos/:id/multi-agent-runs/latest', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return LatestMultiAgentRun.parse(await service.latest(workspaceId, { repoId: req.params.id }));
  });

  app.get('/pulls/:id/multi-agent-runs/latest', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return LatestMultiAgentRun.parse(await service.latest(workspaceId, { prId: req.params.id }));
  });

  app.get('/agents/run-estimates', async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return Estimates.parse(await service.estimates(workspaceId));
  });
}
