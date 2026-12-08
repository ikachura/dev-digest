import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  CreateSkillBody,
  SkillImportRequest,
  SkillImportUrlRequest,
  UpdateSkillBody,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { NotFoundError } from '../../platform/errors.js';
import { IMPORT_BODY_LIMIT } from './constants.js';
import { SkillsService } from './service.js';

const SkillVersionParams = IdParams.extend({ version: z.coerce.number().int().min(1) });

/**
 * Skills module (workspace-scoped).
 *   GET    /skills                  → Skill[] (+ agent_count), sorted by name
 *   GET    /skills/:id              → Skill (+ agent_count)
 *   POST   /skills                  → 201 Skill (version 1 + snapshot)
 *   PUT    /skills/:id              → Skill (body change → version + 1 + snapshot)
 *   DELETE /skills/:id              → 204 (agent_skills cascade)
 *   GET    /skills/:id/versions     → SkillVersion[], newest first
 *   POST   /skills/:id/versions/:version/restore → Skill (old body as a new version)
 *   POST   /skills/import/preview   → SkillImportPreview (parse only, never writes)
 *   POST   /skills/import/url       → SkillImportPreview (fetch one .md from a URL, never writes)
 */
export default async function skillsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new SkillsService(app.container);

  app.get('/skills', async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.list(workspaceId);
  });

  app.get('/skills/:id', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    const skill = await service.get(workspaceId, req.params.id);
    if (!skill) throw new NotFoundError('Skill not found');
    return skill;
  });

  app.post('/skills', { schema: { body: CreateSkillBody } }, async (req, reply) => {
    const { workspaceId } = await getContext(app.container, req);
    const skill = await service.create(workspaceId, req.body);
    reply.status(201);
    return skill;
  });

  app.put(
    '/skills/:id',
    { schema: { params: IdParams, body: UpdateSkillBody } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      const skill = await service.update(workspaceId, req.params.id, req.body);
      if (!skill) throw new NotFoundError('Skill not found');
      return skill;
    },
  );

  app.delete('/skills/:id', { schema: { params: IdParams } }, async (req, reply) => {
    const { workspaceId } = await getContext(app.container, req);
    const ok = await service.delete(workspaceId, req.params.id);
    if (!ok) throw new NotFoundError('Skill not found');
    reply.status(204).send();
  });

  app.get('/skills/:id/versions', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    const versions = await service.listVersions(workspaceId, req.params.id);
    if (!versions) throw new NotFoundError('Skill not found');
    return versions;
  });

  app.post(
    '/skills/:id/versions/:version/restore',
    { schema: { params: SkillVersionParams } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      const skill = await service.restoreVersion(workspaceId, req.params.id, req.params.version);
      if (!skill) throw new NotFoundError('Skill version not found');
      return skill;
    },
  );

  app.post(
    '/skills/import/preview',
    {
      schema: { body: SkillImportRequest },
      bodyLimit: IMPORT_BODY_LIMIT,
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    },
    async (req) => {
      // Tenancy is resolved for consistency even though nothing is read or written.
      await getContext(app.container, req);
      return service.previewImport(req.body);
    },
  );

  app.post(
    '/skills/import/url',
    {
      schema: { body: SkillImportUrlRequest },
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    },
    async (req) => {
      await getContext(app.container, req);
      return service.previewImportUrl(req.body);
    },
  );
}
