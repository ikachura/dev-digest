import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  EvalAgentView,
  EvalCaseView,
  EvalComparison,
  EvalDashboard,
  EvalRunDetail,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { PeriodQuery } from '../_shared/period.js';
import { IdParams } from '../_shared/schemas.js';
import { MAX_RUNS, RUNS_PAGE } from './constants.js';
import { EvalViewsService } from './service.js';

/** "Show more" asks for a larger limit. */
const DashboardQuery = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_RUNS).default(RUNS_PAGE),
});

const CompareQuery = z
  .object({ a: z.string().uuid(), b: z.string().uuid() })
  .refine(({ a, b }) => a.toLowerCase() !== b.toLowerCase(), {
    path: ['b'],
    message: 'Must be another run than a',
  });

/**
 * Views of eval runs (SPEC-11), read-only and workspace scoped; unknown ids → 404.
 *   GET /eval/dashboard         → EvalDashboard
 *   GET /agents/:id/evals       → EvalAgentView; without a period: all runs
 *   GET /eval-cases/:id         → EvalCaseView
 *   GET /eval-runs/compare?a&b  → EvalComparison; runs that cannot be put side by side → 422
 *   GET /eval-runs/:id          → EvalRunDetail
 */
export default async function evalViewsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new EvalViewsService(app.container);

  app.get('/eval/dashboard', { schema: { querystring: DashboardQuery } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return EvalDashboard.parse(await service.dashboard(workspaceId, req.query.limit));
  });

  app.get(
    '/agents/:id/evals',
    { schema: { params: IdParams, querystring: PeriodQuery } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return EvalAgentView.parse(
        await service.agentView(workspaceId, req.params.id, req.query),
      );
    },
  );

  app.get('/eval-cases/:id', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return EvalCaseView.parse(await service.caseView(workspaceId, req.params.id));
  });

  app.get('/eval-runs/compare', { schema: { querystring: CompareQuery } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return EvalComparison.parse(await service.compare(workspaceId, req.query.a, req.query.b));
  });

  app.get('/eval-runs/:id', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return EvalRunDetail.parse(await service.runDetail(workspaceId, req.params.id));
  });
}
