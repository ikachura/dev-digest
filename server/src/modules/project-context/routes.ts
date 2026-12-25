import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  ContextDocumentContent,
  DocumentAttachments,
  ProjectContextList,
  SetDocumentsBody,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { REFRESH_RATE_LIMIT } from './constants.js';
import { ProjectContextService } from './service.js';

const DocumentQuery = z.object({ path: z.string().min(1).max(1024) });
const AttachmentsQuery = z.object({ repo_id: z.string().uuid() });

/**
 * Project context (SPEC-01), workspace scoped.
 *   GET  /repos/:id/context                 → ProjectContextList
 *   GET  /repos/:id/context/document?path=  → ContextDocumentContent
 *   POST /repos/:id/context/refresh         → ProjectContextList after a git fetch
 *   GET  /agents/:id/documents?repo_id=     → DocumentAttachments (same for /skills)
 *   PUT  /agents/:id/documents              → DocumentAttachments (same for /skills)
 */
export default async function projectContextRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new ProjectContextService(app.container);

  app.get('/repos/:id/context', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return ProjectContextList.parse(await service.list(workspaceId, req.params.id));
  });

  app.get(
    '/repos/:id/context/document',
    { schema: { params: IdParams, querystring: DocumentQuery } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return ContextDocumentContent.parse(
        await service.document(workspaceId, req.params.id, req.query.path),
      );
    },
  );

  app.post(
    '/repos/:id/context/refresh',
    { schema: { params: IdParams }, config: { rateLimit: REFRESH_RATE_LIMIT } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      const list = await service.refresh(workspaceId, req.params.id, (what, err) =>
        req.log.warn(
          { repoId: req.params.id, reason: err instanceof Error ? err.message : String(err) },
          what === 'refresh'
            ? 'project context: the clone could not be updated'
            : 'project context: the index run after the refresh failed',
        ),
      );
      return ProjectContextList.parse(list);
    },
  );

  for (const kind of ['agent', 'skill'] as const) {
    const url = `/${kind}s/:id/documents`;

    app.get(
      url,
      { schema: { params: IdParams, querystring: AttachmentsQuery } },
      async (req) => {
        const { workspaceId } = await getContext(app.container, req);
        const owner = { kind, id: req.params.id };
        return DocumentAttachments.parse(
          await service.attachments(workspaceId, owner, req.query.repo_id),
        );
      },
    );

    app.put(url, { schema: { params: IdParams, body: SetDocumentsBody } }, async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      const owner = { kind, id: req.params.id };
      return DocumentAttachments.parse(
        await service.setAttachments(workspaceId, owner, req.body.repo_id, req.body.paths),
      );
    });
  }
}
