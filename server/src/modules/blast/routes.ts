import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { BlastRadius, PrHistory } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { HISTORY_RATE_LIMIT } from './constants.js';
import { PrHistoryService } from './history.service.js';
import { BlastService } from './service.js';

/**
 * Blast radius (M4), workspace scoped through the PR.
 *   GET /pulls/:id/blast → BlastRadius (changed symbols, callers, endpoints, crons)
 *   GET /pulls/:id/history → PrHistory (merged PRs that touched the same files, from GitHub)
 * Unknown PR → 404, bad uuid → 422. Outputs are checked with their contracts.
 */
export default async function blastRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new BlastService(app.container);
  const history = new PrHistoryService(app.container);

  app.get('/pulls/:id/blast', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    const blast = BlastRadius.parse(await service.get(workspaceId, req.params.id));
    req.log.info(
      {
        prId: req.params.id,
        indexedSha: blast.indexed_sha,
        reason: blast.reason,
        totals: blast.totals,
      },
      'blast radius read from the repo-intel index (no parsing, no LLM)',
    );
    return blast;
  });

  app.get(
    '/pulls/:id/history',
    { schema: { params: IdParams }, config: { rateLimit: HISTORY_RATE_LIMIT } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      // Only the message: a GraphQL error also carries the data read so far (titles, paths).
      const logGithubError = (err: unknown) =>
        req.log.warn(
          { prId: req.params.id, reason: err instanceof Error ? err.message : String(err) },
          'prior pull requests could not be read from GitHub',
        );
      return PrHistory.parse(await history.get(workspaceId, req.params.id, logGithubError));
    },
  );
}
