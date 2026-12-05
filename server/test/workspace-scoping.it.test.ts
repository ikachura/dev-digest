import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed, DEFAULT_WORKSPACE_NAME } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import type { SecretsProvider } from '@devdigest/shared';

/**
 * Phase-1 S1/S2/F2/F5 — workspace scoping and route hardening against a real
 * Postgres. The app always resolves the DEFAULT workspace (LocalNoAuthProvider);
 * rows owned by a second workspace must be invisible to it (404).
 */
const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () =>
  loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv);

/** No keys at all — never reads ~/.devdigest/secrets.json or env tokens. */
const noSecrets: SecretsProvider = {
  get: async () => undefined,
  set: async () => undefined,
} as unknown as SecretsProvider;

d('workspace scoping + route hardening (Testcontainers pg)', () => {
  let pg: PgFixture;
  let ownWs: string;
  let other: { repoId: string; prId: string; runId: string; skillId: string };
  let own: { repoId: string; prId: string; agentId: string; donRunId: string; crossPrId: string };

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    await seed(db);
    const [ws] = await db.select().from(t.workspaces).where(eq(t.workspaces.name, DEFAULT_WORKSPACE_NAME));
    ownWs = ws!.id;

    // ---- another tenant's data ----
    const [otherWs] = await db.insert(t.workspaces).values({ name: 'other-tenant' }).returning();
    const [oRepo] = await db
      .insert(t.repos)
      .values({ workspaceId: otherWs!.id, owner: 'evil', name: 'secret', fullName: 'evil/secret' })
      .returning();
    const [oPr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId: otherWs!.id,
        repoId: oRepo!.id,
        number: 1,
        title: 'secret pr',
        author: 'x',
        branch: 'b',
        base: 'main',
        headSha: 'deadbeef',
        status: 'open',
      })
      .returning();
    const [oRun] = await db
      .insert(t.agentRuns)
      .values({ workspaceId: otherWs!.id, prId: oPr!.id, status: 'running', source: 'local' })
      .returning();
    await db.insert(t.runTraces).values({ runId: oRun!.id, trace: { runId: oRun!.id, events: [] } });
    const [oSkill] = await db
      .insert(t.skills)
      .values({
        workspaceId: otherWs!.id,
        name: 'other skill',
        description: 'd',
        type: 'custom',
        source: 'manual',
        body: 'b',
      })
      .returning();
    other = { repoId: oRepo!.id, prId: oPr!.id, runId: oRun!.id, skillId: oSkill!.id };

    // ---- own workspace ----
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId: ownWs, owner: 'acme', name: 'scoping', fullName: 'acme/scoping' })
      .returning();
    const prBase = {
      workspaceId: ownWs,
      author: 'x',
      branch: 'b',
      base: 'main',
      headSha: 'cafebabe',
      status: 'open',
    } as const;
    const [pr] = await db
      .insert(t.pullRequests)
      .values({ ...prBase, repoId: repo!.id, number: 7, title: 'own pr' })
      .returning();
    // An own-workspace PR whose repo_id points at the OTHER tenant's repo
    // (corrupt / forged data) — the repo lookup must not follow it.
    const [crossPr] = await db
      .insert(t.pullRequests)
      .values({ ...prBase, repoId: oRepo!.id, number: 8, title: 'cross pr' })
      .returning();
    const [agent] = await db.select().from(t.agents).where(eq(t.agents.workspaceId, ownWs)).limit(1);
    const [doneRun] = await db
      .insert(t.agentRuns)
      .values({ workspaceId: ownWs, prId: pr!.id, status: 'done', source: 'local' })
      .returning();
    own = {
      repoId: repo!.id,
      prId: pr!.id,
      agentId: agent!.id,
      donRunId: doneRun!.id,
      crossPrId: crossPr!.id,
    };
  });
  afterAll(async () => {
    await pg?.stop();
  });

  const app = () => buildApp({ config: config(), db: pg.handle.db, overrides: { secrets: noSecrets } });

  it("GET /runs/:id/trace → 404 for another workspace's run", async () => {
    const a = await app();
    const res = await a.inject({ method: 'GET', url: `/runs/${other.runId}/trace` });
    expect(res.statusCode).toBe(404);
    await a.close();
  });

  it("POST /runs/:id/cancel → 404 and leaves another workspace's run running", async () => {
    const a = await app();
    // buildApp reaps every 'running' row on boot — put the foreign run back
    // into 'running' AFTER boot so the test sees a genuinely in-flight run.
    await pg.handle.db
      .update(t.agentRuns)
      .set({ status: 'running' })
      .where(eq(t.agentRuns.id, other.runId));
    const res = await a.inject({ method: 'POST', url: `/runs/${other.runId}/cancel` });
    expect(res.statusCode).toBe(404);
    const [row] = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.id, other.runId));
    expect(row!.status).toBe('running');
    await a.close();
  });

  it("GET /runs/:id/events → 404 for another workspace's run and for an unknown run", async () => {
    const a = await app();
    expect((await a.inject({ method: 'GET', url: `/runs/${other.runId}/events` })).statusCode).toBe(404);
    const unknown = '00000000-0000-4000-8000-0000000000aa';
    expect((await a.inject({ method: 'GET', url: `/runs/${unknown}/events` })).statusCode).toBe(404);
    await a.close();
  });

  it('GET /runs/:id/events ends immediately for a finished run with no buffer', async () => {
    const a = await app();
    const res = await a.inject({ method: 'GET', url: `/runs/${own.donRunId}/events` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
    expect(res.payload).not.toContain('data:');
    await a.close();
  });

  it("repo-intel index-state / resync → 404 for another workspace's repo", async () => {
    const a = await app();
    expect((await a.inject({ method: 'GET', url: `/repos/${other.repoId}/index-state` })).statusCode).toBe(404);
    expect((await a.inject({ method: 'POST', url: `/repos/${other.repoId}/resync` })).statusCode).toBe(404);
    // own repo still works
    expect((await a.inject({ method: 'GET', url: `/repos/${own.repoId}/index-state` })).statusCode).toBe(200);
    expect((await a.inject({ method: 'POST', url: `/repos/${own.repoId}/resync` })).statusCode).toBe(202);
    await a.close();
  });

  it("does not follow a PR's repo_id into another workspace", async () => {
    const a = await app();
    const detail = await a.inject({ method: 'GET', url: `/pulls/${own.crossPrId}` });
    expect(detail.statusCode).toBe(404);
    const review = await a.inject({
      method: 'POST',
      url: `/pulls/${own.crossPrId}/review`,
      payload: { agentId: own.agentId },
    });
    expect(review.statusCode).toBe(404);
    expect(review.json().error.message).toBe('Repo not found');
    await a.close();
  });

  it("agent skills: rejects another workspace's skill ids (set + link)", async () => {
    const a = await app();
    const set = await a.inject({
      method: 'POST',
      url: `/agents/${own.agentId}/skills`,
      payload: { skill_ids: [other.skillId] },
    });
    expect(set.statusCode).toBe(404);
    const link = await a.inject({
      method: 'POST',
      url: `/agents/${own.agentId}/skills`,
      payload: { skill_id: other.skillId },
    });
    expect(link.statusCode).toBe(404);
    const links = await pg.handle.db
      .select()
      .from(t.agentSkills)
      .where(eq(t.agentSkills.skillId, other.skillId));
    expect(links).toHaveLength(0);
    await a.close();
  });

  it('F2: POST /pulls/:id/review with no body reaches the handler (400, not 422)', async () => {
    const a = await app();
    const res = await a.inject({ method: 'POST', url: `/pulls/${own.prId}/review` });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('invalid_run_request');
    await a.close();
  });

  it('F5: POST /repos/:id/poll without a GitHub token → 400 github_unavailable', async () => {
    const a = await app();
    const res = await a.inject({ method: 'POST', url: `/repos/${own.repoId}/poll` });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('github_unavailable');
    await a.close();
  });
});
