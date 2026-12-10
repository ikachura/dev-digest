import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthProvider, SecretsProvider } from '@devdigest/shared';
import { SmartDiff } from '@devdigest/shared';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import { SmartDiffRepository } from '../src/modules/smart-diff/repository.js';

/** Smart Diff route via app.inject() with no DB: the repository is spied on. */

const config = loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv);
const WS = '00000000-0000-4000-8000-000000000001';
const PR_ID = '11111111-1111-4111-8111-111111111111';

const auth: AuthProvider = {
  currentUser: async () => ({ id: 'u1' }) as never,
  currentWorkspace: async () => ({ id: WS }) as never,
};
const noSecrets = { get: async () => undefined, set: async () => undefined } as unknown as SecretsProvider;

async function makeApp(llm = new MockLLMProvider('openai')) {
  const app = await buildApp({
    config,
    overrides: { auth, secrets: noSecrets, github: new MockGitHubClient(), llm: { openrouter: llm } },
  });
  return { app, llm };
}

const FILES = [
  { path: 'package-lock.json', additions: 24, deletions: 0 },
  { path: 'docs/rate-limiting.md', additions: 22, deletions: 0 },
  { path: 'src/middleware/ratelimit.test.ts', additions: 40, deletions: 0 },
  { path: 'src/config.ts', additions: 6, deletions: 0 },
  { path: 'src/api/public/index.ts', additions: 3, deletions: 1 },
  { path: 'src/api/users.ts', additions: 9, deletions: 3 },
];

const d = (s: string) => new Date(s);

describe('GET /pulls/:id/smart-diff', () => {
  afterEach(() => vi.restoreAllMocks());

  it('unknown PR → 404', async () => {
    vi.spyOn(SmartDiffRepository.prototype, 'pullInWorkspace').mockResolvedValue(undefined);
    const { app } = await makeApp();
    const res = await app.inject({ method: 'GET', url: `/pulls/${PR_ID}/smart-diff` });
    expect(res.statusCode).toBe(404);
    await app.close();
  });

  it('bad uuid → 422', async () => {
    const pull = vi.spyOn(SmartDiffRepository.prototype, 'pullInWorkspace');
    const { app } = await makeApp();
    const res = await app.inject({ method: 'GET', url: '/pulls/not-a-uuid/smart-diff' });
    expect(res.statusCode).toBe(422);
    expect(pull).not.toHaveBeenCalled();
    await app.close();
  });

  it('groups in ROLE_ORDER; finding_lines only from the latest reviews, dismissed excluded', async () => {
    vi.spyOn(SmartDiffRepository.prototype, 'pullInWorkspace').mockResolvedValue({ id: PR_ID });
    vi.spyOn(SmartDiffRepository.prototype, 'listFiles').mockResolvedValue(FILES);
    vi.spyOn(SmartDiffRepository.prototype, 'listReviewRefs').mockResolvedValue([
      { id: 'a-old', agentId: 'agent-a', createdAt: d('2026-12-01T10:00:00Z') },
      { id: 'a-new', agentId: 'agent-a', createdAt: d('2026-12-02T10:00:00Z') },
      { id: 'anon', agentId: null, createdAt: d('2026-12-01T12:00:00Z') },
    ]);
    const listFindings = vi
      .spyOn(SmartDiffRepository.prototype, 'listFindings')
      .mockResolvedValue([
        { file: 'src/api/users.ts', startLine: 52, dismissedAt: null },
        { file: 'src/api/users.ts', startLine: 45, dismissedAt: null },
        { file: 'src/api/users.ts', startLine: 45, dismissedAt: null },
        { file: 'src/config.ts', startLine: 12, dismissedAt: d('2026-12-03T00:00:00Z') },
        { file: 'docs/rate-limiting.md', startLine: 3, dismissedAt: null },
      ]);
    const { app } = await makeApp();
    const res = await app.inject({ method: 'GET', url: `/pulls/${PR_ID}/smart-diff` });
    expect(res.statusCode).toBe(200);
    const body = res.json();

    expect(SmartDiff.safeParse(body).success).toBe(true);
    expect(listFindings).toHaveBeenCalledTimes(1);
    expect([...listFindings.mock.calls[0]![0]].sort()).toEqual(['a-new', 'anon']);

    expect(body.groups.map((g: { role: string }) => g.role)).toEqual([
      'core',
      'tests',
      'wiring',
      'docs',
      'boilerplate',
    ]);
    const byPath = Object.fromEntries(
      body.groups.flatMap((g: { files: { path: string; finding_lines: number[] }[] }) =>
        g.files.map((f) => [f.path, f.finding_lines]),
      ),
    );
    expect(byPath['src/api/users.ts']).toEqual([45, 52]);
    expect(byPath['src/config.ts']).toEqual([]); // dismissed
    expect(byPath['docs/rate-limiting.md']).toEqual([3]);
    expect(body.split_suggestion.total_lines).toBe(24 + 22 + 40 + 6 + 4 + 12);
    // core keeps input order inside the group
    expect(body.groups[0].files.map((f: { path: string }) => f.path)).toEqual([
      'src/config.ts',
      'src/api/users.ts',
    ]);
    await app.close();
  });

  it('no reviews → 200 with empty finding_lines, no findings query ids, 0 LLM calls', async () => {
    vi.spyOn(SmartDiffRepository.prototype, 'pullInWorkspace').mockResolvedValue({ id: PR_ID });
    vi.spyOn(SmartDiffRepository.prototype, 'listFiles').mockResolvedValue(FILES);
    vi.spyOn(SmartDiffRepository.prototype, 'listReviewRefs').mockResolvedValue([]);
    const listFindings = vi.spyOn(SmartDiffRepository.prototype, 'listFindings').mockResolvedValue([]);
    const { app, llm } = await makeApp();
    const res = await app.inject({ method: 'GET', url: `/pulls/${PR_ID}/smart-diff` });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(listFindings).toHaveBeenCalledWith([]);
    for (const g of body.groups) for (const f of g.files) expect(f.finding_lines).toEqual([]);
    expect(SmartDiff.safeParse(body).success).toBe(true);
    expect(llm.calls).toHaveLength(0);
    await app.close();
  });
});
