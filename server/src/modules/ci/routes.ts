import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  CiExportInput,
  CiExportPreview,
  CiExportResult,
  CiPostAs,
  CiRunsView,
  CiSecretStatus,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { RUNS_PAGE } from './constants.js';
import { ExportService } from './export.service.js';
import { RunsService } from './runs.service.js';

const RepoName = CiExportInput.shape.repo;

/** `triggers` is a list with commas, in the order the workflow gets. */
const PreviewQuery = z.object({
  repo: RepoName,
  triggers: z
    .string()
    .transform((s) => s.split(','))
    .pipe(CiExportInput.shape.triggers),
  post_as: CiPostAs,
});

const RunsQuery = z.object({
  agent_id: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(10_000).default(RUNS_PAGE),
  refresh: z.enum(['true', 'false']).default('false'),
});

/**
 * Export to CI and CI runs (SPEC-09), workspace scoped.
 *   GET  /agents/:id/ci-export → CiExportPreview, no GitHub call
 *   GET  /agents/:id/ci-secret → CiSecretStatus
 *   POST /agents/:id/export-ci → CiExportResult: a PR or a zip
 *   GET  /ci-runs              → CiRunsView, after reading GitHub at most once in 60 s
 */
export default async function ciRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const exports = new ExportService(app.container);
  const runs = new RunsService(app.container);

  app.get(
    '/agents/:id/ci-export',
    { schema: { params: IdParams, querystring: PreviewQuery } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return CiExportPreview.parse(await exports.preview(workspaceId, req.params.id, req.query));
    },
  );

  app.get(
    '/agents/:id/ci-secret',
    { schema: { params: IdParams, querystring: z.object({ repo: RepoName }) } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return CiSecretStatus.parse(
        await exports.secretStatus(workspaceId, req.params.id, req.query.repo),
      );
    },
  );

  app.post(
    '/agents/:id/export-ci',
    {
      schema: { params: IdParams, body: CiExportInput },
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return CiExportResult.parse(await exports.export(workspaceId, req.params.id, req.body));
    },
  );

  app.get('/ci-runs', { schema: { querystring: RunsQuery } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    const { agent_id: agentId, limit, refresh } = req.query;
    return CiRunsView.parse(
      await runs.view(workspaceId, { agentId, limit, refresh: refresh === 'true' }, req.log),
    );
  });
}
