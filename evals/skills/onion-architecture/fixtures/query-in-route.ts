// server/src/modules/workspace/routes.ts
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import * as t from '../../db/schema.js';
import { getContext } from '../_shared/context.js';

export default async function workspaceRoutes(app: FastifyInstance) {
  const { container } = app;

  app.get('/workspace', async (req) => {
    const { workspaceId } = await getContext(container, req);
    const repos = await container.db.select().from(t.repos).where(eq(t.repos.workspaceId, workspaceId));
    return {
      workspaceId,
      cloneDir: container.config.cloneDir,
      repos: repos.map((r) => ({ id: r.id, full_name: r.fullName, cloned: Boolean(r.clonePath) })),
    };
  });
}
