import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import type { RepoIntel } from '../src/modules/repo-intel/types.js';
import type { ConventionCandidate, ConventionList, ExtractConventionsResult, Skill } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[conventions] Docker not available — skipping integration tests.');
}

const USERS_TS = [
  'export async function loadUser(id: string) {',
  '  const user = await db.users.find(id);',
  '  const posts = await db.posts.findMany({ userId: id });',
  '  return { user, posts };',
  '}',
].join('\n');
const REDIS_TS = "export const redis = new Redis(config.redisUrl);\n";

const EXTRACTION = {
  candidates: [
    {
      rule: 'Always use async/await instead of .then() chains',
      evidence_path: 'src/users.ts',
      evidence_snippet: 'const user = await db.users.find(id);\nconst posts = await db.posts.findMany({ userId: id });',
      confidence: 0.91,
    },
    {
      rule: 'Redis access goes through src/lib/redis.ts singleton',
      evidence_path: 'src/lib/redis.ts',
      evidence_snippet: 'export const redis = new Redis(config.redisUrl);',
      confidence: 0.85,
    },
    {
      rule: 'Errors are wrapped in AppError',
      evidence_path: 'src/users.ts',
      evidence_snippet: 'throw new AppError("not_found");', // not in the file → dropped
      confidence: 0.7,
    },
    {
      rule: 'Handlers live in src/handlers',
      evidence_path: 'src/handlers/index.ts', // file not sampled → dropped
      evidence_snippet: 'export const handlers = [];',
      confidence: 0.6,
    },
  ],
};

/**
 * HW2 Conventions Extractor against real Postgres with a mock LLM: one model
 * call per run, unfounded candidates dropped by code, accept/reject/edit, a
 * re-scan that starts over (all candidates pending again), and a
 * `convention`/`extracted` skill built only from accepted candidates.
 */
d('conventions extractor (Testcontainers pg)', () => {
  let pg: PgFixture;
  let clone: string;
  let repoId: string;
  let llm: MockLLMProvider;
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    pg = await startPg();
    const db = pg.handle.db;
    await seed(db);
    const [ws] = await db.select().from(t.workspaces);
    clone = await mkdtemp(join(tmpdir(), 'conv-'));
    await mkdir(join(clone, 'src/lib'), { recursive: true });
    await writeFile(join(clone, 'src/users.ts'), USERS_TS);
    await writeFile(join(clone, 'src/lib/redis.ts'), REDIS_TS);
    await writeFile(join(clone, 'tsconfig.json'), '{ "compilerOptions": { "strict": true } }');
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId: ws!.id, owner: 'acme', name: 'conv', fullName: 'acme/conv', clonePath: clone })
      .returning();
    repoId = repo!.id;

    llm = new MockLLMProvider('openai', { structuredBySchema: { ConventionExtraction: EXTRACTION } });
    const repoIntel = {
      getConventionSamples: async () => ['src/users.ts', 'src/lib/redis.ts'],
    } as unknown as RepoIntel;
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    app = await buildApp({
      config,
      db,
      overrides: {
        git: new MockGitClient(),
        github: new MockGitHubClient(),
        llm: { openai: llm, openrouter: llm },
        repoIntel,
      },
    });
  });

  afterAll(async () => {
    await app?.close();
    await pg?.stop();
    if (clone) await rm(clone, { recursive: true, force: true });
  });

  const extract = async () => {
    const res = await app.inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` });
    expect(res.statusCode).toBe(200);
    return res.json() as ExtractConventionsResult;
  };
  const patch = (id: string, payload: object) =>
    app.inject({ method: 'PATCH', url: `/repos/${repoId}/conventions/${id}`, payload });

  it('starts empty', async () => {
    const res = await app.inject({ method: 'GET', url: `/repos/${repoId}/conventions` });
    expect(res.json()).toEqual({ items: [], last_scan_at: null });
  });

  it('extracts with ONE model call on code-picked files and drops unfounded candidates', async () => {
    const out = await extract();
    expect(llm.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);
    expect(out.sampled_files).toEqual(['tsconfig.json', 'src/users.ts', 'src/lib/redis.ts']);
    expect(out.dropped).toBe(2);
    expect(out.items.map((i) => i.rule)).toEqual([
      'Always use async/await instead of .then() chains',
      'Redis access goes through src/lib/redis.ts singleton',
    ]);
    const first = out.items[0]!;
    expect(first).toMatchObject({
      evidence_path: 'src/users.ts',
      evidence_start_line: 2,
      evidence_end_line: 3,
      status: 'pending',
      accepted: false,
    });
    expect(first.evidence_snippet).toContain('  const user = await db.users.find(id);');
    expect(out.last_scan_at).not.toBeNull();
  });

  it('accepts, rejects and edits; a re-scan starts over with every candidate pending', async () => {
    const { items } = (await app.inject({ method: 'GET', url: `/repos/${repoId}/conventions` })).json() as ConventionList;
    const [asyncRule, redisRule] = items;
    const acc = await patch(asyncRule!.id, { status: 'accepted', rule: 'Use async/await, never .then() chains' });
    expect(acc.statusCode).toBe(200);
    expect(acc.json()).toMatchObject({ status: 'accepted', accepted: true, rule: 'Use async/await, never .then() chains' });
    expect((await patch(redisRule!.id, { status: 'rejected' })).json()).toMatchObject({ status: 'rejected', accepted: false });
    expect((await patch(redisRule!.id, {})).statusCode).toBe(422);

    const again = await extract();
    // Earlier decisions are not carried over: the fresh list is all pending.
    expect(again.items.map((i) => i.status)).toEqual(['pending', 'pending']);
    expect(again.items.map((i) => i.rule)).toContain('Always use async/await instead of .then() chains');
    expect(again.dropped).toBe(2);
  });

  it('builds a convention/extracted skill only from accepted candidates', async () => {
    const { items } = (await app.inject({ method: 'GET', url: `/repos/${repoId}/conventions` })).json() as ConventionList;
    const accepted = (await patch(items[0]!.id, { status: 'accepted' })).json() as ConventionCandidate;
    const rejected = (await patch(items[1]!.id, { status: 'rejected' })).json() as ConventionCandidate;

    const bad = await app.inject({
      method: 'POST',
      url: `/repos/${repoId}/conventions/skill`,
      payload: { name: 'repo-conventions', description: 'House rules', body: '# x', convention_ids: [accepted.id, rejected.id] },
    });
    expect(bad.statusCode).toBe(422);

    const res = await app.inject({
      method: 'POST',
      url: `/repos/${repoId}/conventions/skill`,
      payload: {
        name: 'repo-conventions',
        description: 'House rules of acme/conv',
        body: `# repo-conventions\n\n- ${accepted.rule}`,
        convention_ids: [accepted.id],
      },
    });
    expect(res.statusCode).toBe(201);
    const skill = res.json() as Skill;
    expect(skill).toMatchObject({ type: 'convention', source: 'extracted', evidence_files: ['src/users.ts'] });

    const dup = await app.inject({
      method: 'POST',
      url: `/repos/${repoId}/conventions/skill`,
      payload: { name: 'repo-conventions', description: 'd', body: 'b', convention_ids: [accepted.id] },
    });
    expect(dup.statusCode).toBe(409);

    const [row] = await pg.handle.db.select().from(t.skills).where(eq(t.skills.id, skill.id));
    expect(row!.body).not.toContain('Redis');
  });

  it('409 when the repo has no clone; 404 for an unknown repo', async () => {
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    const [bare] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: ws!.id, owner: 'acme', name: 'bare', fullName: 'acme/bare' })
      .returning();
    const res = await app.inject({ method: 'POST', url: `/repos/${bare!.id}/conventions/extract` });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('repo_not_cloned');
    const missing = await app.inject({ method: 'GET', url: `/repos/00000000-0000-4000-8000-000000000000/conventions` });
    expect(missing.statusCode).toBe(404);
  });
});
