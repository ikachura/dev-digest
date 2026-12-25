import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { BRIEF_RATE_LIMIT } from './constants.js';
import { BriefService } from './service.js';

/**
 * PR Brief module (workspace scoped).
 *   GET  /pulls/:id/brief → PrBriefState, from the database only
 *   POST /pulls/:id/brief → PrBriefState, after the generation (at most 1 LLM call)
 */
export default async function briefRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new BriefService(app.container);

  app.get('/pulls/:id/brief', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.get(workspaceId, req.params.id);
  });

  app.post(
    '/pulls/:id/brief',
    { schema: { params: IdParams }, config: { rateLimit: BRIEF_RATE_LIMIT } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.generate(workspaceId, req.params.id, req.log);
    },
  );
}
