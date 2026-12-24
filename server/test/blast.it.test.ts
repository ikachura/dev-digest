import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { BlastRadius, type CodeIndex } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed, DEFAULT_WORKSPACE_NAME } from '../src/db/seed.js';
import { BlastRepository } from '../src/modules/blast/repository.js';
import { RepoIntelRepository } from '../src/modules/repo-intel/repository.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient, MockSecretsProvider } from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;
if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[blast] Docker not available — skipping integration tests.');
}

const config = () =>
  loadConfig({
    ...process.env,
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    REPO_INTEL_ENABLED: 'true',
  } as NodeJS.ProcessEnv);

const SHA = '720e62c0000000000000000000000000000000aa';
const DECL = 'src/limit.ts';
/** 25 callers of `rateLimit`; c00 has the highest rank, c24 the lowest of them. */
const MANY = Array.from({ length: 25 }, (_, i) => `src/callers/c${String(i).padStart(2, '0')}.ts`);

/** Throws AND records: the facade swallows codeIndex errors, so only the calls prove it. */
const forbidden = () => {
  throw new Error('blast must not read the clone');
};
const codeIndex = {
  grep: vi.fn(forbidden),
  symbols: vi.fn(forbidden),
  references: vi.fn(forbidden),
} satisfies CodeIndex;

/**
 * Blast radius against real Postgres: references are linked by the real
 * `resolveReferences` SQL, then read through `GET /pulls/:id/blast`.
 */
d('blast radius (Testcontainers pg)', () => {
  let pg: PgFixture;
  let ownWs: string;
  let otherWs: string;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let seq = 0;

  const db = () => pg.handle.db;

  /** Repo with a clone path (so the clone fallback would be reachable) and one PR. */
  async function makePr(workspaceId: string, files: string[]) {
    const name = `blast-repo-${seq++}`;
    const [repo] = await db()
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}`, clonePath: `/nonexistent/${name}` })
      .returning();
    const [pr] = await db()
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 1,
        title: 'blast',
        author: 'dev',
        branch: 'feat/blast',
        base: 'main',
        headSha: 'deadbeef',
        additions: 0,
        deletions: 0,
        filesCount: files.length,
        status: 'needs_review',
      })
      .returning();
    if (files.length > 0) {
      await db()
        .insert(t.prFiles)
        .values(files.map((path) => ({ prId: pr!.id, path, additions: 1, deletions: 0 })));
    }
    return { repoId: repo!.id, prId: pr!.id };
  }

  async function setState(repoId: string, status: 'full' | 'partial' | 'failed') {
    await db()
      .insert(t.repoIndexState)
      .values({ repoId, lastIndexedSha: SHA, indexerVersion: 1, status });
  }

  /**
   * `src/limit.ts` declares `rateLimit` (25 callers) and `buildKey` (3 callers,
   * all ranked below every `rateLimit` caller).
   */
  async function indexRepo(repoId: string, status: 'full' | 'partial') {
    const symbol = (path: string, name: string, line: number, endLine: number) => ({
      repoId,
      path,
      name,
      kind: 'function',
      line,
      endLine,
      exported: true,
    });
    const keyCallers = ['src/jobs/cleanup.ts', 'src/api/a.ts', 'src/api/b.ts'];
    await db()
      .insert(t.symbols)
      .values([
        symbol(DECL, 'rateLimit', 1, 10),
        symbol(DECL, 'buildKey', 12, 20),
        symbol('src/jobs/cleanup.ts', 'cleanup', 1, 40),
      ]);

    const importers = [...MANY, ...keyCallers, DECL];
    await db()
      .insert(t.fileEdges)
      .values(importers.map((fromFile) => ({ repoId, fromFile, toFile: DECL })));

    const ref = (fromPath: string, toSymbol: string, line: number) => ({ repoId, fromPath, toSymbol, line });
    await db()
      .insert(t.references)
      .values([
        ...MANY.map((path) => ref(path, 'rateLimit', 14)),
        // Second call in the same file, stored later but higher up.
        ref(MANY[0]!, 'rateLimit', 7),
        ...keyCallers.map((path) => ref(path, 'buildKey', 31)),
        // The declaring file calls its own symbol.
        ref(DECL, 'buildKey', 5),
        // Same name, but no import edge to the declaring file: not a caller.
        ref('src/unrelated.ts', 'rateLimit', 3),
      ]);

    const ranked = [...MANY, DECL, ...keyCallers, 'src/unrelated.ts'];
    await db()
      .insert(t.fileRank)
      .values(
        ranked.map((filePath, i) => ({
          repoId,
          filePath,
          pagerank: ranked.length - i,
          hotness: 0,
          rank: ranked.length - i,
          percentile: 50,
        })),
      );

    await db()
      .insert(t.fileFacts)
      .values([
        { repoId, filePath: MANY[0]!, endpoints: ['GET /top'], crons: [] },
        // Beyond the 20-caller cap: its endpoint must still be counted.
        { repoId, filePath: MANY[24]!, endpoints: ['GET /capped'], crons: [] },
        { repoId, filePath: 'src/jobs/cleanup.ts', endpoints: [], crons: ['0 3 * * *'] },
        { repoId, filePath: 'src/unrelated.ts', endpoints: ['GET /unrelated'], crons: ['* * * * *'] },
      ]);

    await setState(repoId, status);
    await new RepoIntelRepository(db()).resolveReferences(repoId, { reset: true });
  }

  const get = async (prId: string) => {
    const res = await app.inject({ method: 'GET', url: `/pulls/${prId}/blast` });
    return { status: res.statusCode, json: res.json() };
  };
  const blastOf = async (prId: string) => {
    const { status, json } = await get(prId);
    expect(status).toBe(200);
    return BlastRadius.parse(json);
  };
  const impactOf = (blast: BlastRadius, symbol: string) =>
    blast.downstream.find((x) => x.symbol === symbol)!;

  beforeAll(async () => {
    pg = await startPg();
    await seed(db());
    const [ws] = await db().select().from(t.workspaces).where(eq(t.workspaces.name, DEFAULT_WORKSPACE_NAME));
    ownWs = ws!.id;
    const [other] = await db().insert(t.workspaces).values({ name: 'blast-other-tenant' }).returning();
    otherWs = other!.id;
    app = await buildApp({
      config: config(),
      db: db(),
      overrides: {
        secrets: new MockSecretsProvider(),
        git: new MockGitClient(),
        github: new MockGitHubClient(),
        codeIndex,
      },
    });
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  describe('indexed repository', () => {
    let repoId: string;
    let prId: string;

    beforeAll(async () => {
      ({ repoId, prId } = await makePr(ownWs, [DECL]));
      await indexRepo(repoId, 'full');
    });

    it('caps callers per symbol at 20 with the honest total; the other symbol is not cut', async () => {
      const blast = await blastOf(prId);

      const rate = impactOf(blast, 'rateLimit');
      expect(rate.callers.map((c) => c.file)).toEqual(MANY.slice(0, 20));
      expect(rate.callers_total).toBe(25);
      expect(rate.callers[0]).toEqual({ name: 'c00.ts', file: MANY[0], line: 7 });

      const key = impactOf(blast, 'buildKey');
      expect(key.callers.map((c) => c.file)).toEqual(['src/jobs/cleanup.ts', 'src/api/a.ts', 'src/api/b.ts']);
      expect(key.callers_total).toBe(3);

      expect(blast.totals).toEqual({ symbols: 2, callers: 28, endpoints: 2, crons: 1 });
      expect(blast).toMatchObject({ changed_files: 1, degraded: false, reason: null, indexed_sha: SHA });
      expect(codeIndex.references).not.toHaveBeenCalled();
      expect(codeIndex.symbols).not.toHaveBeenCalled();
    });

    it('drops the declaring file from its callers and attributes endpoints and crons to their symbol', async () => {
      const blast = await blastOf(prId);

      const key = impactOf(blast, 'buildKey');
      expect(key.callers.map((c) => c.file)).not.toContain(DECL);
      expect(key.callers[0]).toEqual({ name: 'cleanup', file: 'src/jobs/cleanup.ts', line: 31 });
      expect(key.endpoints_affected).toEqual([]);
      expect(key.crons_affected).toEqual(['0 3 * * *']);

      const rate = impactOf(blast, 'rateLimit');
      expect(rate.endpoints_affected).toEqual(['GET /capped', 'GET /top']);
      expect(rate.crons_affected).toEqual([]);
    });
  });

  it('partial index: returns the data marked degraded with index_partial', async () => {
    const { repoId, prId } = await makePr(ownWs, [DECL]);
    await indexRepo(repoId, 'partial');

    const blast = await blastOf(prId);

    expect(blast).toMatchObject({ degraded: true, reason: 'index_partial', indexed_sha: SHA });
    expect(blast.totals).toEqual({ symbols: 2, callers: 28, endpoints: 2, crons: 1 });
    expect(impactOf(blast, 'rateLimit').callers).toHaveLength(20);
    expect(blast.summary).toContain('callers may be missing');
  });

  it('a rebuild in progress turns a full index partial and keeps its SHA and updated_at', async () => {
    const { repoId, prId } = await makePr(ownWs, [DECL]);
    await indexRepo(repoId, 'full');
    const repository = new RepoIntelRepository(pg.handle.db);
    const before = await repository.tryGetIndexState(repoId);

    await repository.markIndexIncomplete(repoId);

    expect(await repository.tryGetIndexState(repoId)).toEqual({ ...before, status: 'partial' });
    expect(await blastOf(prId)).toMatchObject({ degraded: true, reason: 'index_partial' });
  });

  it('no state row or a failed one: impact is unknown and the clone is never read', async () => {
    const missing = await makePr(ownWs, [DECL]);
    const failed = await makePr(ownWs, [DECL]);
    await setState(failed.repoId, 'failed');

    for (const [prId, reason] of [
      [missing.prId, 'no_data'],
      [failed.prId, 'index_failed'],
    ] as const) {
      expect(await blastOf(prId)).toMatchObject({
        changed_files: 1,
        changed_symbols: [],
        downstream: [],
        totals: null,
        degraded: true,
        reason,
        indexed_sha: null,
      });
    }
    expect(codeIndex.symbols).not.toHaveBeenCalled();
    expect(codeIndex.references).not.toHaveBeenCalled();
    expect(codeIndex.grep).not.toHaveBeenCalled();
  });

  it('PR of another workspace and unknown PR are 404', async () => {
    const foreign = await makePr(otherWs, [DECL]);
    await indexRepo(foreign.repoId, 'full');

    const res = await get(foreign.prId);
    expect(res.status).toBe(404);
    expect(JSON.stringify(res.json)).not.toContain('rateLimit');
    expect((await get('00000000-0000-4000-8000-000000000000')).status).toBe(404);
  });

  it('the GitHub reference of a PR is scoped to its workspace', async () => {
    const own = await makePr(ownWs, [DECL]);
    const foreign = await makePr(otherWs, [DECL]);
    const repo = new BlastRepository(db());

    expect(await repo.pullRefInWorkspace(ownWs, own.prId)).toEqual({
      number: 1,
      owner: 'acme',
      name: expect.stringMatching(/^blast-repo-/),
    });
    expect(await repo.pullRefInWorkspace(ownWs, foreign.prId)).toBeUndefined();
  });

  it('PR without files: changed_files 0, not degraded, totals null', async () => {
    const { repoId, prId } = await makePr(ownWs, []);
    await setState(repoId, 'full');

    expect(await blastOf(prId)).toMatchObject({
      changed_files: 0,
      changed_symbols: [],
      downstream: [],
      totals: null,
      degraded: false,
      reason: null,
    });
  });
});
