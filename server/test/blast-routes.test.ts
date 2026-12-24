import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthProvider, SecretsProvider } from '@devdigest/shared';
import { BlastRadius } from '@devdigest/shared';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import { BlastRepository } from '../src/modules/blast/repository.js';
import type { BlastResult, RepoIntel } from '../src/modules/repo-intel/types.js';

/** Blast route via app.inject() with no DB: repository spied on, facade stubbed. */

const config = loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv);
const WS = '00000000-0000-4000-8000-000000000001';
const PR_ID = '11111111-1111-4111-8111-111111111111';
const REPO_ID = '22222222-2222-4222-8222-222222222222';

const auth: AuthProvider = {
  currentUser: async () => ({ id: 'u1' }) as never,
  currentWorkspace: async () => ({ id: WS }) as never,
};
const noSecrets = { get: async () => undefined, set: async () => undefined } as unknown as SecretsProvider;

const EMPTY: BlastResult = {
  changedSymbols: [],
  callers: [],
  impactedEndpoints: [],
  degraded: true,
  reason: 'no_data',
};

async function makeApp(result: BlastResult = EMPTY) {
  const llm = new MockLLMProvider('openai');
  const getBlastRadius = vi.fn<RepoIntel['getBlastRadius']>(async () => result);
  const app = await buildApp({
    config,
    overrides: {
      auth,
      secrets: noSecrets,
      github: new MockGitHubClient(),
      llm: { openrouter: llm },
      repoIntel: { getBlastRadius } as unknown as RepoIntel,
    },
  });
  // The repo-intel plugin registers its job handlers on its own service, so the stub is enough.
  return { app, llm, getBlastRadius };
}

describe('GET /pulls/:id/blast', () => {
  afterEach(() => vi.restoreAllMocks());

  it('unknown or foreign PR → 404, scoped by workspace', async () => {
    const pull = vi.spyOn(BlastRepository.prototype, 'pullInWorkspace').mockResolvedValue(undefined);
    const { app, getBlastRadius } = await makeApp();
    const res = await app.inject({ method: 'GET', url: `/pulls/${PR_ID}/blast` });
    expect(res.statusCode).toBe(404);
    expect(pull).toHaveBeenCalledWith(WS, PR_ID);
    expect(getBlastRadius).not.toHaveBeenCalled();
    await app.close();
  });

  it('bad uuid → 422', async () => {
    const pull = vi.spyOn(BlastRepository.prototype, 'pullInWorkspace');
    const { app } = await makeApp();
    const res = await app.inject({ method: 'GET', url: '/pulls/not-a-uuid/blast' });
    expect(res.statusCode).toBe(422);
    expect(pull).not.toHaveBeenCalled();
    await app.close();
  });

  it('no stored files → own state, the facade is not called', async () => {
    vi.spyOn(BlastRepository.prototype, 'pullInWorkspace').mockResolvedValue({ id: PR_ID, repoId: REPO_ID });
    vi.spyOn(BlastRepository.prototype, 'listFilePaths').mockResolvedValue([]);
    const { app, getBlastRadius } = await makeApp();
    const res = await app.inject({ method: 'GET', url: `/pulls/${PR_ID}/blast` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ changed_files: 0, totals: null, degraded: false, reason: null });
    expect(getBlastRadius).not.toHaveBeenCalled();
    await app.close();
  });

  it('no index → 200 with the reason and unknown totals', async () => {
    vi.spyOn(BlastRepository.prototype, 'pullInWorkspace').mockResolvedValue({ id: PR_ID, repoId: REPO_ID });
    vi.spyOn(BlastRepository.prototype, 'listFilePaths').mockResolvedValue(['src/a.ts']);
    const { app } = await makeApp();
    const res = await app.inject({ method: 'GET', url: `/pulls/${PR_ID}/blast` });
    expect(res.statusCode).toBe(200);
    expect(BlastRadius.safeParse(res.json()).success).toBe(true);
    expect(res.json()).toMatchObject({
      changed_files: 1,
      totals: null,
      degraded: true,
      reason: 'no_data',
      indexed_sha: null,
    });
    await app.close();
  });

  it('happy path: grouped map from the index only, 0 LLM calls', async () => {
    vi.spyOn(BlastRepository.prototype, 'pullInWorkspace').mockResolvedValue({ id: PR_ID, repoId: REPO_ID });
    vi.spyOn(BlastRepository.prototype, 'listFilePaths').mockResolvedValue(['src/a.ts', 'README.md']);
    const { app, llm, getBlastRadius } = await makeApp({
      changedSymbols: [{ name: 'A', file: 'src/a.ts', kind: 'class' }],
      callers: [{ file: 'src/routes.ts', symbol: 'routes', viaSymbol: 'A', line: 4, rank: 1 }],
      impactedEndpoints: ['GET /a'],
      factsByFile: { 'src/routes.ts': { endpoints: ['GET /a'], crons: [] } },
      symbolStats: [{ viaSymbol: 'A', callersTotal: 1, callerFiles: ['src/routes.ts'] }],
      indexedSha: 'sha-1',
      degraded: false,
    });
    const res = await app.inject({ method: 'GET', url: `/pulls/${PR_ID}/blast` });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(BlastRadius.parse(body)).toEqual(body);
    expect(body).toEqual({
      changed_symbols: [{ name: 'A', file: 'src/a.ts', kind: 'class' }],
      downstream: [
        {
          symbol: 'A',
          callers: [{ name: 'routes', file: 'src/routes.ts', line: 4 }],
          callers_total: 1,
          endpoints_affected: ['GET /a'],
          crons_affected: [],
        },
      ],
      summary: '1 symbol changed, 1 caller, 1 endpoint, 0 crons.',
      changed_files: 2,
      totals: { symbols: 1, callers: 1, endpoints: 1, crons: 0 },
      file_facts: [{ file: 'src/routes.ts', endpoints: ['GET /a'], crons: [] }],
      degraded: false,
      reason: null,
      indexed_sha: 'sha-1',
    });
    expect(getBlastRadius).toHaveBeenCalledTimes(1);
    expect(getBlastRadius).toHaveBeenCalledWith(REPO_ID, ['src/a.ts', 'README.md'], { indexOnly: true });
    expect(llm.calls).toHaveLength(0);
    await app.close();
  });
});
