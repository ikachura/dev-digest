import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { INTENT_GET_RATE_LIMIT, INTENT_REGENERATE_RATE_LIMIT } from './constants.js';
import { IntentService } from './service.js';

/**
 * Intent layer (M3), workspace scoped through the PR.
 *   GET  /pulls/:id/intent             → PrIntentResponse (cached, or computed: 1 LLM call)
 *   POST /pulls/:id/intent/regenerate  → PrIntentResponse (forced compute)
 * A failed compute is 200 with `error` (the card renders it); unknown PR → 404.
 */
export default async function intentRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new IntentService(app.container);

  app.get(
    '/pulls/:id/intent',
    { schema: { params: IdParams }, config: { rateLimit: INTENT_GET_RATE_LIMIT } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.get(workspaceId, req.params.id, req.log);
    },
  );

  app.post(
    '/pulls/:id/intent/regenerate',
    { schema: { params: IdParams }, config: { rateLimit: INTENT_REGENERATE_RATE_LIMIT } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.regenerate(workspaceId, req.params.id, req.log);
    },
  );
}
