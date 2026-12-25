import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { GENERATE_RATE_LIMIT } from './constants.js';
import { OnboardingService } from './service.js';

/**
 * Onboarding tour module (workspace + repo scoped).
 *   GET  /repos/:id/onboarding → OnboardingState
 *   POST /repos/:id/onboarding → OnboardingState, after the generation (at most 1 LLM call)
 */
export default async function onboardingRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new OnboardingService(app.container);

  app.get('/repos/:id/onboarding', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.get(workspaceId, req.params.id);
  });

  app.post(
    '/repos/:id/onboarding',
    { schema: { params: IdParams }, config: { rateLimit: GENERATE_RATE_LIMIT } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.generate(workspaceId, req.params.id, req.log);
    },
  );
}
