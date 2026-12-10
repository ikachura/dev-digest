import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { SmartDiff } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { SmartDiffService } from './service.js';

/**
 * Smart Diff (M3), workspace scoped through the PR.
 *   GET /pulls/:id/smart-diff → SmartDiff (files grouped by role + finding lines; no LLM)
 * Unknown PR → 404, bad uuid → 422. The output is checked with `SmartDiff.parse`.
 */
export default async function smartDiffRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new SmartDiffService(app.container);

  app.get('/pulls/:id/smart-diff', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return SmartDiff.parse(await service.get(workspaceId, req.params.id));
  });
}
