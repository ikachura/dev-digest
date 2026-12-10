import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import type { PrIntentResponse } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed, DEFAULT_WORKSPACE_NAME } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import {
  MockGitClient,
  MockGitHubClient,
  MockLLMProvider,
  MockSecretsProvider,
} from '../src/adapters/mocks.js';
import { IntentRepository } from '../src/modules/intent/repository.js';

/**
 * Hermetic guard: PR-derived external URLs must never reach the network here.
 * (No test body links an external URL; this makes a regression fail loudly.)
 */
vi.mock('../src/platform/safe-fetch.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/platform/safe-fetch.js')>()),
  fetchPublicText: vi.fn(async () => {
    throw new Error('intent.it: external fetch is not allowed in tests');
  }),
}));

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[intent] Docker not available — skipping integration tests.');
}

const config = () =>
  loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv);

const EXTRACTION = {
  intent: 'Rate-limit public endpoints per API key, as the spec describes.',
  in_scope: ['Limiter middleware'],
  out_of_scope: ['Billing'],
  risk_areas: [{ label: 'Redis dependency', kind: 'dependency' }],
  basis: 'stated',
  confidence: 'high',
  unexplained_files: [],
};
const SPEC_TEXT = '# Rate limit spec\nEvery public endpoint gets 100 req/min per key.';

/**
 * M3 intent layer against real Postgres: repository SQL (workspace join,
 * commit order, upsert on pr_id), the seeded PR #482 served fresh with no LLM
 * (AC13 / D18), cache hit vs recompute vs forced regenerate (AC7), sources
 * with a repo doc read at head (AC3), 404 across workspaces and the
 * no-model-key 200 (D4). No real keys: secrets are an empty MockSecretsProvider,
 * GitHub / git / LLM are mocks.
 */
d('intent layer (Testcontainers pg)', () => {
  let pg: PgFixture;
  let ownWs: string;
  let otherWs: string;
  let seededPrId: string;
  let llm: MockLLMProvider;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let noKeyApp: Awaited<ReturnType<typeof buildApp>>;
  let seq = 0;

  const db = () => pg.handle.db;

  async function makePr(workspaceId: string, body: string | null = 'Add a limiter.') {
    const name = `intent-repo-${seq++}`;
    const [repo] = await db()
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await db()
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 7,
        title: 'Add rate limiting',
        author: 'dev',
        branch: 'feat/rl',
        base: 'main',
        headSha: 'deadbeef',
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'needs_review',
        body,
      })
      .returning();
    return pr!;
  }

  const getIntent = async (target = app, prId = seededPrId) => {
    const res = await target.inject({ method: 'GET', url: `/pulls/${prId}/intent` });
    return { status: res.statusCode, body: res.json() as PrIntentResponse };
  };
  const llmCalls = () => llm.calls.filter((c) => c.method === 'completeStructured').length;

  beforeAll(async () => {
    pg = await startPg();
    await seed(db());
    const [ws] = await db().select().from(t.workspaces).where(eq(t.workspaces.name, DEFAULT_WORKSPACE_NAME));
    ownWs = ws!.id;
    const [other] = await db().insert(t.workspaces).values({ name: 'intent-other-tenant' }).returning();
    otherWs = other!.id;
    const [seeded] = await db()
      .select()
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.workspaceId, ownWs), eq(t.pullRequests.number, 482)));
    seededPrId = seeded!.id;

    llm = new MockLLMProvider('openai', { structuredBySchema: { IntentExtraction: EXTRACTION } });
    app = await buildApp({
      config: config(),
      db: db(),
      overrides: {
        secrets: new MockSecretsProvider(),
        git: new MockGitClient(),
        github: new MockGitHubClient({ files: { 'specs/rate-limit.md': SPEC_TEXT } }),
        llm: { openrouter: llm },
      },
    });
    noKeyApp = await buildApp({
      config: config(),
      db: db(),
      overrides: {
        secrets: new MockSecretsProvider(),
        git: new MockGitClient(),
        github: new MockGitHubClient(),
      },
    });
  });

  afterAll(async () => {
    await app?.close();
    await noKeyApp?.close();
    await pg?.stop();
  });

  // ---- repository SQL ------------------------------------------------------

  it('repository: getPullForIntent is scoped by the PR workspace (join)', async () => {
    const repo = new IntentRepository(db());
    const own = await repo.getPullForIntent(ownWs, seededPrId);
    expect(own).toMatchObject({ id: seededPrId, number: 482, owner: 'acme', name: 'payments-api' });
    expect(await repo.getPullForIntent(otherWs, seededPrId)).toBeUndefined();
  });

  it('repository: commit messages oldest first, undated last', async () => {
    const pr = await makePr(ownWs);
    await db()
      .insert(t.prCommits)
      .values([
        { prId: pr.id, sha: 'c3', message: 'undated', author: 'dev', committedAt: null },
        { prId: pr.id, sha: 'c2', message: 'second', author: 'dev', committedAt: new Date('2026-12-02T00:00:00Z') },
        { prId: pr.id, sha: 'c1', message: 'first', author: 'dev', committedAt: new Date('2026-12-01T00:00:00Z') },
      ]);
    expect(await new IntentRepository(db()).listCommitMessages(pr.id)).toEqual(['first', 'second', 'undated']);
  });

  it('repository: upsert replaces the single row per PR', async () => {
    const pr = await makePr(ownWs);
    const repo = new IntentRepository(db());
    const base = {
      intent: 'v1',
      in_scope: ['a'],
      out_of_scope: [],
      basis: 'stated' as const,
      confidence: 'high' as const,
      risk_areas: [],
      unexplained_files: [],
      sources: [],
      model: 'm',
      provider: 'openrouter',
      tokens_in: 1,
      tokens_out: 2,
      cost_usd: 0.1,
      cost_estimated: false,
      input_hash: 'h1',
    };
    await repo.upsert(pr.id, base);
    const second = await repo.upsert(pr.id, { ...base, intent: 'v2', input_hash: 'h2', confidence: 'low' });
    expect(second).toMatchObject({ intent: 'v2', input_hash: 'h2', confidence: 'low' });
    const rows = await db().select().from(t.prIntent).where(eq(t.prIntent.prId, pr.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.intent).toBe('v2');
    expect(await repo.get(pr.id)).toMatchObject({ intent: 'v2', input_hash: 'h2' });
  });

  // ---- routes over the seeded PR (order matters: seeded → edited → regenerated) ----

  it('seeded PR #482: GET is fresh with the seeded intent and 0 LLM calls', async () => {
    const { status, body } = await getIntent();
    expect(status).toBe(200);
    expect(body.state).toBe('fresh');
    expect(body.error).toBeNull();
    expect(body.intent).toMatchObject({
      intent: 'Protect public endpoints from abuse by adding per-key rate limiting.',
      basis: 'stated',
      confidence: 'high',
      model: 'seed',
    });
    expect(body.intent!.in_scope).toContain('Token-bucket rate limiter middleware');
    expect(body.intent!.risk_areas).toEqual(
      expect.arrayContaining([{ label: 'New dependency: ioredis', kind: 'dependency' }]),
    );
    expect(body.intent).not.toHaveProperty('input_hash');
    expect(llmCalls()).toBe(0);
  });

  it('body edit → GET recomputes once, reads the linked repo doc at head, persists', async () => {
    await db()
      .update(t.pullRequests)
      .set({ body: 'Implements specs/rate-limit.md. Closes #471.' })
      .where(eq(t.pullRequests.id, seededPrId));

    const { status, body } = await getIntent();
    expect(status).toBe(200);
    expect(llmCalls()).toBe(1);
    expect(body.state).toBe('fresh');
    expect(body.intent).toMatchObject({
      intent: EXTRACTION.intent,
      provider: 'openrouter',
      basis: 'stated',
      confidence: 'high',
    });
    expect(body.intent!.sources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'repo_doc',
          ref: 'specs/rate-limit.md',
          status: 'used',
          via: 'github',
          chars: SPEC_TEXT.length,
        }),
        expect.objectContaining({ kind: 'issue', ref: '#471', status: 'used' }),
      ]),
    );
    // the spec text reached the model prompt
    const req = llm.calls.at(-1)!.req as { messages: { role: string; content: string }[] };
    expect(req.messages.find((m) => m.role === 'user')!.content).toContain('100 req/min per key');

    const [row] = await db().select().from(t.prIntent).where(eq(t.prIntent.prId, seededPrId));
    expect(row!.intent).toBe(EXTRACTION.intent);
    expect(row!.model).toBe('deepseek/deepseek-v4-flash');
    expect(row!.inputHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('second GET with unchanged inputs → cache hit, no new LLM call', async () => {
    const { body } = await getIntent();
    expect(body.state).toBe('fresh');
    expect(body.intent!.intent).toBe(EXTRACTION.intent);
    expect(llmCalls()).toBe(1);
  });

  it('new head SHA → GET recomputes', async () => {
    await db().update(t.pullRequests).set({ headSha: 'f00dcafe' }).where(eq(t.pullRequests.id, seededPrId));
    await getIntent();
    expect(llmCalls()).toBe(2);
    await getIntent();
    expect(llmCalls()).toBe(2);
  });

  it('regenerate → forced compute even when the cache is fresh', async () => {
    const res = await app.inject({ method: 'POST', url: `/pulls/${seededPrId}/intent/regenerate` });
    expect(res.statusCode).toBe(200);
    expect((res.json() as PrIntentResponse).state).toBe('fresh');
    expect(llmCalls()).toBe(3);
    // still exactly one row for the PR
    expect(await db().select().from(t.prIntent).where(eq(t.prIntent.prId, seededPrId))).toHaveLength(1);
  });

  // Rate caps (GET 60/min, regenerate 5/min) are not testable here: app.ts does
  // not register @fastify/rate-limit when NODE_ENV=test, so no route answers 429.

  // ---- isolation + failure semantics ----------------------------------------

  it("another workspace's PR → 404 on GET and regenerate, no LLM call", async () => {
    const foreign = await makePr(otherWs, 'Closes #1');
    const before = llmCalls();
    expect((await app.inject({ method: 'GET', url: `/pulls/${foreign.id}/intent` })).statusCode).toBe(404);
    expect(
      (await app.inject({ method: 'POST', url: `/pulls/${foreign.id}/intent/regenerate` })).statusCode,
    ).toBe(404);
    expect(llmCalls()).toBe(before);
    expect(await db().select().from(t.prIntent).where(eq(t.prIntent.prId, foreign.id))).toHaveLength(0);
  });

  it('no model key (empty secrets, no openrouter override) → 200 {intent:null, state:missing, no_model_key}', async () => {
    const pr = await makePr(ownWs, 'Brand new PR.');
    const { status, body } = await getIntent(noKeyApp, pr.id);
    expect(status).toBe(200);
    expect(body.intent).toBeNull();
    expect(body.state).toBe('missing');
    expect(body.error?.code).toBe('no_model_key');
    expect(await db().select().from(t.prIntent).where(eq(t.prIntent.prId, pr.id))).toHaveLength(0);
  });

  it('no model key with a cached record → 200 stale with the cached intent', async () => {
    // seeded PR has a stored intent; change its body so the cache no longer matches
    await db().update(t.pullRequests).set({ body: 'Edited again.' }).where(eq(t.pullRequests.id, seededPrId));
    const { status, body } = await getIntent(noKeyApp);
    expect(status).toBe(200);
    expect(body.state).toBe('stale');
    expect(body.intent!.intent).toBe(EXTRACTION.intent);
    expect(body.error?.code).toBe('no_model_key');
  });
});
