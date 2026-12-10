import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthProvider, LLMProvider, PrIntentResponse, SecretsProvider } from '@devdigest/shared';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import { IntentRepository, type CachedIntent, type PullForIntent } from '../src/modules/intent/repository.js';
import { computeIntentInputHash } from '../src/modules/intent/helpers.js';
import { linkRefs, parseDocLinks, parseIssueLinks } from '../src/modules/intent/links.domain.js';

/**
 * Intent routes via app.inject() with no DB: the repository is spied on, the
 * feature-model lookup (a settings query) is mocked, auth/secrets/LLM/GitHub are
 * container overrides, and the external fetcher is a stub.
 */

vi.mock('../src/modules/settings/feature-models.js', () => ({
  resolveFeatureModel: vi.fn(async () => ({ provider: 'openrouter', model: 'deepseek/deepseek-v4-flash' })),
}));

const fetchStub = vi.hoisted(() =>
  vi.fn(async (url: string) => ({
    text: '# Plan\nAdd a limiter.',
    finalUrl: url,
    contentType: 'text/markdown',
  })),
);
vi.mock('../src/platform/safe-fetch.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/platform/safe-fetch.js')>()),
  fetchPublicText: fetchStub,
}));

const config = loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv);
const WS = '00000000-0000-4000-8000-000000000001';
const PR_ID = '11111111-1111-4111-8111-111111111111';

const auth: AuthProvider = {
  currentUser: async () => ({ id: 'u1' }) as never,
  currentWorkspace: async () => ({ id: WS }) as never,
};
const noSecrets = { get: async () => undefined, set: async () => undefined } as unknown as SecretsProvider;

const EXTRACTION = {
  intent: 'Add rate limiting to public API endpoints.',
  in_scope: ['Token-bucket limiter'],
  out_of_scope: [],
  risk_areas: [{ label: 'Public API', kind: 'api' }],
  basis: 'stated',
  confidence: 'high',
  unexplained_files: ['src/api/users.ts', 'not/a/changed/file.ts'],
};

function pull(body: string | null): PullForIntent {
  return {
    id: PR_ID,
    repoId: 'r1',
    number: 482,
    title: 'Add rate limiting to public API endpoints',
    body,
    branch: 'feat/rate-limit-public',
    headSha: 'a1b2c3d4',
    owner: 'acme',
    name: 'payments-api',
    clonePath: null,
  };
}

const FILES = [
  { path: 'src/api/users.ts', additions: 3, deletions: 1, patch: null },
  { path: 'src/middleware/rate-limit.ts', additions: 40, deletions: 0, patch: null },
];

function hashFor(p: PullForIntent): string {
  const repo = { owner: p.owner, name: p.name };
  return computeIntentInputHash({
    title: p.title,
    body: p.body,
    branch: p.branch,
    headSha: p.headSha,
    links: linkRefs(parseIssueLinks(p.body ?? '', repo), parseDocLinks(p.body ?? '', repo)),
  });
}

function cachedFor(p: PullForIntent, inputHash: string): CachedIntent {
  return {
    pr_id: p.id,
    intent: 'Cached intent.',
    in_scope: ['a'],
    out_of_scope: [],
    basis: 'stated',
    confidence: 'high',
    risk_areas: [],
    unexplained_files: [],
    sources: [],
    model: 'seed',
    provider: null,
    tokens_in: null,
    tokens_out: null,
    cost_usd: null,
    cost_estimated: false,
    generated_at: '2026-12-01T00:00:00.000Z',
    input_hash: inputHash,
  };
}

function stubRepo(p: PullForIntent | undefined, cached?: CachedIntent) {
  vi.spyOn(IntentRepository.prototype, 'getPullForIntent').mockResolvedValue(p);
  vi.spyOn(IntentRepository.prototype, 'listFiles').mockResolvedValue(FILES);
  vi.spyOn(IntentRepository.prototype, 'listCommitMessages').mockResolvedValue(['Add limiter']);
  vi.spyOn(IntentRepository.prototype, 'get').mockResolvedValue(cached);
  return vi
    .spyOn(IntentRepository.prototype, 'upsert')
    .mockImplementation(async (prId, rec) => ({
      ...rec,
      pr_id: prId,
      generated_at: '2026-12-10T00:00:00.000Z',
    }));
}

async function makeApp(opts: { llm?: LLMProvider; github?: MockGitHubClient } = {}) {
  return buildApp({
    config,
    overrides: {
      auth,
      secrets: noSecrets,
      github: opts.github ?? new MockGitHubClient(),
      ...(opts.llm ? { llm: { openrouter: opts.llm } } : {}),
    },
  });
}

const intentLlm = () =>
  new MockLLMProvider('openai', { structuredBySchema: { IntentExtraction: EXTRACTION } });

describe('intent routes', () => {
  beforeEach(() => fetchStub.mockClear());
  afterEach(() => vi.restoreAllMocks());

  it('GET computes on a cache miss: gated intent, sources, metadata, fresh', async () => {
    const p = pull('Add rate limiting. Closes #471.');
    const upsert = stubRepo(p);
    const llm = intentLlm();
    const app = await makeApp({ llm });

    const res = await app.inject({ method: 'GET', url: `/pulls/${PR_ID}/intent` });
    expect(res.statusCode).toBe(200);
    const body = res.json() as PrIntentResponse;
    expect(body.state).toBe('fresh');
    expect(body.error).toBeNull();
    expect(body.intent?.intent).toBe(EXTRACTION.intent);
    expect(body.intent?.provider).toBe('openrouter');
    expect(body.intent?.model).toBe('deepseek/deepseek-v4-flash');
    expect(body.intent?.tokens_in).toBe(100);
    // the gate keeps only real changed paths
    expect(body.intent?.unexplained_files).toEqual(['src/api/users.ts']);
    expect(body.intent?.sources?.map((s) => [s.kind, s.status])).toEqual(
      expect.arrayContaining([
        ['title', 'used'],
        ['description', 'used'],
        ['issue', 'used'],
      ]),
    );
    expect(body.intent).not.toHaveProperty('input_hash');
    expect(llm.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);
    expect(upsert).toHaveBeenCalledWith(PR_ID, expect.objectContaining({ input_hash: hashFor(p) }));
    await app.close();
  });

  it('GET with a fresh cache does no network: no GitHub, no LLM, no fetch', async () => {
    const p = pull('Read [the plan](https://example.com/plan.md). Fixes #9.');
    const upsert = stubRepo(p, cachedFor(p, hashFor(p)));
    const github = new MockGitHubClient();
    const getIssue = vi.spyOn(github, 'getIssue');
    const getFile = vi.spyOn(github, 'getFileContent');
    const llm = intentLlm();
    const app = await makeApp({ llm, github });

    const res = await app.inject({ method: 'GET', url: `/pulls/${PR_ID}/intent` });
    expect(res.statusCode).toBe(200);
    const body = res.json() as PrIntentResponse;
    expect(body.state).toBe('fresh');
    expect(body.intent?.intent).toBe('Cached intent.');
    expect(llm.calls).toHaveLength(0);
    expect(getIssue).not.toHaveBeenCalled();
    expect(getFile).not.toHaveBeenCalled();
    expect(fetchStub).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
    await app.close();
  });

  it('no model key → 200 with intent null, state missing, error no_model_key', async () => {
    stubRepo(pull('Add rate limiting.'));
    const app = await makeApp(); // no LLM override, no secrets → ConfigError
    const res = await app.inject({ method: 'GET', url: `/pulls/${PR_ID}/intent` });
    expect(res.statusCode).toBe(200);
    const body = res.json() as PrIntentResponse;
    expect(body.intent).toBeNull();
    expect(body.state).toBe('missing');
    expect(body.error?.code).toBe('no_model_key');
    await app.close();
  });

  it('regenerate with a stale cache and a failing LLM → cached record, state stale', async () => {
    const p = pull('Add rate limiting.');
    stubRepo(p, cachedFor(p, hashFor(p)));
    const failing = {
      id: 'openrouter',
      completeStructured: async () => {
        throw new Error('upstream 500');
      },
    } as unknown as LLMProvider;
    const app = await makeApp({ llm: failing });
    const res = await app.inject({ method: 'POST', url: `/pulls/${PR_ID}/intent/regenerate` });
    expect(res.statusCode).toBe(200);
    const body = res.json() as PrIntentResponse;
    expect(body.state).toBe('stale');
    expect(body.intent?.intent).toBe('Cached intent.');
    expect(body.error?.code).toBe('llm_failed');
    await app.close();
  });

  it('external doc URLs are fetched with allowLoopbackUrls:false only', async () => {
    const p = pull(
      'Plan: https://example.com/plan.md?token=secret and the spec http://127.0.0.1:3001/spec.md',
    );
    const upsert = stubRepo(p);
    const app = await makeApp({ llm: intentLlm() });
    const res = await app.inject({ method: 'GET', url: `/pulls/${PR_ID}/intent` });
    expect(res.statusCode).toBe(200);

    expect(fetchStub).toHaveBeenCalled();
    for (const [, opts] of fetchStub.mock.calls as unknown as [string, { allowLoopbackUrls: boolean }][]) {
      expect(opts.allowLoopbackUrls).toBe(false);
    }
    // stored refs drop the query string
    const stored = upsert.mock.calls[0]![1].sources ?? [];
    const external = stored.filter((s) => s.kind === 'external_doc');
    expect(external.length).toBeGreaterThan(0);
    for (const s of external) expect(s.ref).not.toContain('token');
    await app.close();
  });

  it('PR outside the workspace → 404; bad uuid → 422', async () => {
    stubRepo(undefined);
    const app = await makeApp({ llm: intentLlm() });
    const missing = await app.inject({ method: 'GET', url: `/pulls/${PR_ID}/intent` });
    expect(missing.statusCode).toBe(404);
    const bad = await app.inject({ method: 'POST', url: '/pulls/not-a-uuid/intent/regenerate' });
    expect(bad.statusCode).toBe(422);
    await app.close();
  });
});
