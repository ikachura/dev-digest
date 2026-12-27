import type { FastifyInstance } from 'fastify';
import type {} from '@fastify/rate-limit';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { EvalCaseInput } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { EvalCasesService } from './cases.service.js';
import { EvalRunsService } from './runs.service.js';

const LaunchBody = z.object({ trials: z.union([z.literal(1), z.literal(3), z.literal(5)]) });

/**
 * Cases of an agent, their drafts from findings, and eval runs (SPEC-11), workspace scoped.
 *   GET    /findings/:id/eval-draft       → EvalCaseDraft; stores nothing
 *   GET    /pulls/:id/eval-cases          → PullEvalCases
 *   POST   /agents/:id/eval-cases         → 201 EvalCase
 *   PUT    /eval-cases/:id                → EvalCase
 *   DELETE /eval-cases/:id                → the deleted EvalCase
 *   POST   /agents/:id/eval-runs          → 201 { run_id }
 *   POST   /eval-cases/:id/run            → 201 { run_id }
 *   POST   /eval/runs                     → 201 EvalRunsStarted
 *   POST   /eval-runs/:id/cancel          → { ok }
 *   POST   /eval-runs/:id/make-current    → Agent
 * The views of the runs are in `modules/eval-views`.
 */
export default async function evalsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const cases = new EvalCasesService(app.container);
  const runs = new EvalRunsService(app.container, app.log);

  app.get('/findings/:id/eval-draft', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return cases.draft(workspaceId, req.params.id);
  });

  app.get('/pulls/:id/eval-cases', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return cases.ofPull(workspaceId, req.params.id);
  });

  app.post(
    '/agents/:id/eval-cases',
    { schema: { params: IdParams, body: EvalCaseInput } },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      const created = await cases.create(workspaceId, req.params.id, req.body);
      reply.status(201);
      return created;
    },
  );

  app.put(
    '/eval-cases/:id',
    { schema: { params: IdParams, body: EvalCaseInput.omit({ finding_id: true }) } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return cases.update(workspaceId, req.params.id, req.body);
    },
  );

  app.delete('/eval-cases/:id', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return cases.delete(workspaceId, req.params.id);
  });

  // ---- launches: paid, so they share one limit ------------------------------
  // One handler for the three routes. `config.rateLimit.groupId` would not do: the
  // in-memory store of the plugin counts each route on its own. Off in tests.
  const limited = app.hasDecorator('rateLimit')
    ? { onRequest: app.rateLimit({ max: 10, timeWindow: '1 minute' }) }
    : {};

  app.post(
    '/agents/:id/eval-runs',
    { schema: { params: IdParams, body: LaunchBody }, ...limited },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      const { runId } = await runs.launch(workspaceId, req.params.id, req.body);
      reply.status(201);
      return { run_id: runId };
    },
  );

  app.post(
    '/eval-cases/:id/run',
    { schema: { params: IdParams }, ...limited },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      const { runId } = await runs.launchCase(workspaceId, req.params.id);
      reply.status(201);
      return { run_id: runId };
    },
  );

  app.post('/eval/runs', { schema: { body: LaunchBody }, ...limited }, async (req, reply) => {
    const { workspaceId } = await getContext(app.container, req);
    const started = await runs.launchAll(workspaceId, req.body.trials);
    reply.status(201);
    return started;
  });

  app.post('/eval-runs/:id/cancel', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    await runs.cancel(workspaceId, req.params.id);
    return { ok: true };
  });

  app.post('/eval-runs/:id/make-current', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return runs.makeCurrent(workspaceId, req.params.id);
  });
}
