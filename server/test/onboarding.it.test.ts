import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import type { OnboardingState } from '@devdigest/shared';
import { OpenRouterProvider } from '@devdigest/reviewer-core';
import {
  MockAuthProvider,
  MockGitClient,
  MockGitHubClient,
  MockLLMProvider,
  MockSecretsProvider,
} from '../src/adapters/mocks.js';
import { buildApp } from '../src/app.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { OnboardingService } from '../src/modules/onboarding/service.js';
import { INDEXER_VERSION } from '../src/modules/repo-intel/constants.js';
import type { Container, ContainerOverrides } from '../src/platform/container.js';
import { loadConfig } from '../src/platform/config.js';
import { dockerAvailable, startPg, type PgFixture } from './helpers/pg.js';

/** SPEC-02 generation, storage and routes: real Postgres and index facade, mock model. */

const d = (await dockerAvailable()) ? describe : describe.skip;

const FILES: Record<string, string> = {
  '.git/HEAD': 'ref: refs/heads/main\n',
  '.git/objects/keep': '',
  '.git/refs/keep': '',
  'README.md': '# Shop\nMARKER-README sells things.\n',
  'package.json': JSON.stringify({
    scripts: { dev: 'MARKER-SCRIPT; tsx src/app.ts' },
    dependencies: { fastify: '5', 'bad\u0000name': '1' },
  }),
  'pnpm-lock.yaml': '',
  'src/app.ts': 'export function start() {}\n',
  'src/db.ts': 'export function query() {} // TODO pool\n',
  'src/users.ts': 'export function users() {}\n',
  'test/app.test.ts': "import { start } from '../src/app';\n",
};

const ANSWER = {
  overview: 'MARKER-ANSWER A `fastify` shop.\u0000',
  diagram: {
    nodes: [
      { id: 'a', label: 'API' },
      { id: 'b', label: 'Postgres' },
    ],
    edges: [{ from: 'a', to: 'b' }],
  },
  critical_paths: [
    { path: 'src/users.ts', text: 'Serves users.' },
    { path: 'src/invented.ts', text: 'Does not exist.' },
  ],
  reading_path: [{ path: 'src/app.ts', text: 'Starts the server.' }],
  first_tasks: [],
};

d('onboarding tour (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let count = 0;
  const cleanup: (() => Promise<unknown>)[] = [];

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    workspaceId = (await pg.handle.db.select().from(t.workspaces))[0]!.id;
  });
  afterEach(async () => {
    for (const fn of cleanup.splice(0).reverse()) await fn();
  });
  afterAll(() => pg?.stop());

  const tourLlm = (answer: unknown = ANSWER) =>
    new MockLLMProvider('openai', { structuredBySchema: { OnboardingTour: answer } });
  /** A model that throws, or waits until it is released. */
  const customLlm = (run: () => Promise<unknown>) => {
    const llm = tourLlm();
    const original = llm.completeStructured.bind(llm);
    llm.completeStructured = (async (req: never) => {
      const result = await original(req);
      await run();
      return result;
    }) as never;
    return llm;
  };
  const failing = (message: string) => customLlm(() => Promise.reject(new Error(message)));
  const modelCalls = (llm: MockLLMProvider) =>
    llm.calls.filter((c) => c.method === 'completeStructured');

  async function start(
    opts: { llm?: unknown; enabled?: boolean; overrides?: ContainerOverrides } = {},
  ) {
    const config = loadConfig({
      ...process.env,
      NODE_ENV: 'test',
      REPO_INTEL_ENABLED: String(opts.enabled ?? true),
    } as NodeJS.ProcessEnv);
    const app = await buildApp({
      config,
      db: pg.handle.db,
      overrides: {
        git: new MockGitClient(),
        github: new MockGitHubClient(),
        secrets: new MockSecretsProvider(),
        ...(opts.llm ? { llm: { openrouter: opts.llm as never } } : {}),
        ...opts.overrides,
      },
    });
    cleanup.push(() => app.close());
    const call = async (method: 'GET' | 'POST', repoId: string) => {
      const res = await app.inject({ method, url: `/repos/${repoId}/onboarding` });
      expect(res.statusCode).toBe(200);
      return res.json() as OnboardingState;
    };
    return {
      app,
      container: (app as unknown as { container: Container }).container,
      get: (repoId: string) => call('GET', repoId),
      post: (repoId: string) => call('POST', repoId),
    };
  }

  async function addRepo(files: Record<string, string> | null = FILES) {
    const name = `shop-${(count += 1)}`;
    let clone: string | null = null;
    if (files) {
      clone = await mkdtemp(join(tmpdir(), 'onboarding-'));
      const root = clone;
      cleanup.push(() => rm(root, { recursive: true, force: true }));
      for (const [path, text] of Object.entries(files)) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), text);
      }
    }
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}`, clonePath: clone })
      .returning();
    return { id: repo!.id, clone: clone! };
  }

  /** Index rows as a full run at `sha-a` would leave them; ranks tie on purpose. */
  async function addIndex(
    repoId: string,
    opts: { status?: string; ranks?: Record<string, number>; stats?: object } = {},
  ) {
    const db = pg.handle.db;
    await db.insert(t.repoIndexState).values({
      repoId,
      lastIndexedSha: 'sha-a',
      indexerVersion: INDEXER_VERSION,
      status: opts.status ?? 'full',
      filesIndexed: 4,
      filesSkipped: 0,
      stats: opts.stats ?? {},
    } as never);
    const ranks = opts.ranks ?? {
      'src/users.ts': 0.2,
      'src/db.ts': 0.2,
      'src/app.ts': 0.5,
      'test/app.test.ts': 0.1,
    };
    await db.insert(t.fileRank).values(
      Object.entries(ranks).map(([filePath, rank]) => ({
        repoId, filePath, rank, pagerank: rank, hotness: 0, percentile: 50,
      })) as never,
    );
    await db.insert(t.fileFacts).values({
      repoId, filePath: 'src/users.ts', endpoints: ['GET /users'], crons: [],
    } as never);
    await db.insert(t.fileEdges).values([
      { repoId, fromFile: 'test/app.test.ts', toFile: 'src/app.ts' },
      { repoId, fromFile: 'src/app.ts', toFile: 'src/users.ts' },
      { repoId, fromFile: 'src/users.ts', toFile: 'src/db.ts' },
    ]);
    await db.insert(t.symbols).values(
      ['src/app.ts', 'src/db.ts', 'src/users.ts'].map((path) => ({
        repoId, path, name: 'fn', kind: 'function', line: 1, exported: true, signature: 'function fn()',
      })) as never,
    );
  }

  const savedRow = async (repoId: string) =>
    (await pg.handle.db.select().from(t.onboarding).where(eq(t.onboarding.repoId, repoId)))[0];

  it('AC-5: 404 for an unknown repository and for another workspace, also while a generation runs', async () => {
    let release = () => {};
    const llm = customLlm(() => new Promise<void>((resolve) => (release = resolve)));
    const { app, get, post } = await start({ llm });
    const { id } = await addRepo();
    await addIndex(id);
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other' }).returning();
    const foreign = await start({
      llm,
      overrides: {
        auth: new MockAuthProvider(undefined, { id: other!.id, name: 'other' } as never),
      },
    });
    const status = async (a: typeof app, method: 'GET' | 'POST', repoId: string) =>
      (await a.inject({ method, url: `/repos/${repoId}/onboarding` })).statusCode;

    const unknown = '00000000-0000-4000-8000-000000000000';
    expect(await status(app, 'GET', unknown)).toBe(404);
    expect(await status(app, 'POST', unknown)).toBe(404);

    const allowed = post(id);
    await vi.waitFor(() => expect(modelCalls(llm)).toHaveLength(1));
    expect(await status(foreign.app, 'GET', id)).toBe(404);
    expect(await status(foreign.app, 'POST', id)).toBe(404);
    release();
    expect((await allowed).tour?.reason).toBeNull();
    expect((await get(id)).generating).toBe(false);
  });

  it('AC-6: without a clone or source files nothing is generated or saved', async () => {
    const llm = tourLlm();
    const { get, post } = await start({ llm });
    const { 'src/app.ts': _a, 'src/db.ts': _b, 'src/users.ts': _c, 'test/app.test.ts': _d, ...docs } = FILES;
    const cases = [
      [await addRepo(null), 'no_clone'],
      [await addRepo(docs), 'no_source_files'], // the index is not usable either
    ] as const;
    for (const [repo, unavailable] of cases) {
      expect(await get(repo.id)).toMatchObject({ tour: null, unavailable });
      expect(await post(repo.id)).toEqual({
        tour: null, unavailable, generating: false, outdated: false, failure: null,
      });
      expect(await savedRow(repo.id)).toBeUndefined();
    }
    expect(modelCalls(llm)).toHaveLength(0);

    // one source file above 400 KB is still a source file
    const big = await addRepo({ ...docs, 'big.js': `//${'x'.repeat(401 * 1024)}` });
    expect((await get(big.id)).unavailable).toBeNull();
    expect((await post(big.id)).tour?.reason).toBe('index_missing');
  });

  it('AC-6, AC-11: a saved tour survives the loss of the clone, with the reason as a failure', async () => {
    const { get, post } = await start({ llm: tourLlm() });
    const { id, clone } = await addRepo();
    await addIndex(id);
    const before = (await post(id)).tour;
    await rm(join(clone, '.git'), { recursive: true });
    const after = await post(id);
    expect(after).toMatchObject({ failure: 'no_clone', unavailable: null });
    expect(after.tour).toEqual(before);
    expect((await get(id)).failure).toBe('no_clone');
  });

  it('AC-7, AC-10, AC-13, AC-15: an index that is not usable gives a skeleton from the clone, then a hint', async () => {
    const llm = tourLlm();
    const { id } = await addRepo();
    const off = await start({ llm, enabled: false });
    await addIndex(id);
    const { tour, outdated } = await off.post(id);
    expect(tour).toEqual({
      reason: 'index_off',
      commit: null,
      generated_at: expect.any(String),
      index: null,
      overview: {
        text: null, diagram: null, dependencies: ['fastify', 'badname'], folders: ['src', 'test'], routes: null,
      },
      critical_paths: [],
      commands: ['pnpm install', 'pnpm run dev'],
      reading_path: [],
      first_tasks: [],
      missing: ['critical_paths', 'reading_path', 'first_tasks'],
    });
    expect(outdated).toBe(false);
    expect((await off.get(id)).tour).toEqual(tour); // saved

    const on = await start({ llm });
    expect((await on.get(id)).outdated).toBe(true);
    await pg.handle.db.update(t.repoIndexState).set({ status: 'failed' }).where(eq(t.repoIndexState.repoId, id));
    expect((await on.post(id)).tour?.reason).toBe('index_failed'); // skeleton replaces skeleton
    expect(modelCalls(llm)).toHaveLength(0);
  });

  it('AC-8, AC-14, AC-17, AC-20..AC-23: one model answer explains the files code picked', async () => {
    const llm = tourLlm();
    const { get, post } = await start({ llm });
    const { id } = await addRepo({ ...FILES, 'src/big.ts': 'x'.repeat(401 * 1024) });
    await addIndex(id);
    const state = await post(id);

    expect(modelCalls(llm)).toHaveLength(1);
    expect((modelCalls(llm)[0]!.req as { maxRetries: number }).maxRetries).toBe(0);
    expect(state).toMatchObject({ unavailable: null, generating: false, outdated: false, failure: null });
    const tour = state.tour!;
    expect(tour).toMatchObject({
      reason: null,
      commit: 'sha-a',
      index: { files: 4, source_files: 5, warning: ['too_large'] },
      missing: [],
    });
    expect(tour.overview).toMatchObject({ text: 'MARKER-ANSWER A `fastify` shop.', routes: 1 }); // D16: no NUL
    expect(tour.overview.diagram).toBe('flowchart LR\n  n0["API"]\n  n1["Postgres"]\n  n0 --> n1');
    expect(tour.critical_paths[0]).toEqual({
      path: 'src/users.ts',
      text: 'Serves users.',
      fact: { kind: 'entry', routes: ['GET /users'], crons: [] },
    });
    // equal ranks by path; a file the model left out keeps the found fact
    expect(tour.reading_path).toEqual([
      { path: 'src/app.ts', text: 'Starts the server.', fact: null },
      { path: 'src/db.ts', text: null, fact: null },
      { path: 'src/users.ts', text: null, fact: null },
    ]);
    expect(tour.first_tasks).toEqual([
      { path: 'src/db.ts', text: null, fact: { kind: 'comment', line: 1, text: 'TODO pool' } },
      { path: 'src/users.ts', text: null, fact: { kind: 'no_test' } },
    ]);
    expect(JSON.stringify(tour)).not.toContain('invented');
    expect((await get(id)).tour).toEqual(tour);
  });

  it('AC-20, AC-22: a file gone from the clone gives way to the next; one that grew above 400 KB stays', async () => {
    const { post } = await start({ llm: tourLlm() });
    const { id, clone } = await addRepo();
    await addIndex(id);
    await rm(join(clone, 'src/db.ts'));
    await writeFile(join(clone, 'src/users.ts'), 'x'.repeat(401 * 1024));
    const { tour } = await post(id);
    expect(tour!.reading_path.map((f) => f.path)).toEqual(['src/app.ts', 'src/users.ts']);
    expect(JSON.stringify(tour)).not.toContain('src/db.ts'); // not in an import chain either
  });

  it.each([
    ['no key', null, 'no_api_key'],
    ['a failed call', failing('503 upstream MARKER'), 'model_failed'],
    ['a timeout', failing('Request timed out.'), 'model_timeout'],
    ['an invalid answer', tourLlm({ overview: 1 }), 'invalid_answer'],
    ['an empty overview', tourLlm({ ...ANSWER, overview: ' ' }), 'invalid_answer'],
  ])('AC-9..AC-11: %s gives a skeleton, or leaves a full tour as it was', async (_name, llm, reason) => {
    const broken = await start({ llm });
    const good = await start({ llm: tourLlm() });
    const { id } = await addRepo();
    await addIndex(id);

    const first = await broken.post(id);
    expect(first).toMatchObject({ failure: null, tour: { reason, commit: 'sha-a' } });
    expect(first.tour!.reading_path).toHaveLength(3); // index facts stay

    const full = (await good.post(id)).tour;
    expect(full!.reason).toBeNull();
    const again = await broken.post(id);
    expect(again).toMatchObject({ failure: reason });
    expect(again.tour).toEqual(full);
    expect((await broken.get(id)).failure).toBe(reason);
    expect((await good.post(id)).failure).toBeNull();
  });

  describe('with the real OpenRouter provider', () => {
    /** A local server in place of openrouter.ai: the SDK does not use the global fetch. */
    const generate = async (content: string) => {
      let requests = 0;
      const server = createServer((_req, res) => {
        requests += 1;
        res.setHeader('content-type', 'application/json').end(
          JSON.stringify({
            choices: [{ message: { role: 'assistant', content } }],
            usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.002 },
          }),
        );
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      cleanup.push(async () => void server.close());
      const baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const { post } = await start({ llm: new OpenRouterProvider('test-key', { baseURL }) });
      const { id } = await addRepo();
      await addIndex(id);
      const tour = (await post(id)).tour!;
      return { tour, requests };
    };

    it.each([
      ['an answer of the wrong shape', '{"overview": 1}'],
      ['an answer cut in the middle', JSON.stringify(ANSWER).slice(0, 80)],
    ])('AC-8, AC-9: %s is not repaired', async (_name, content) => {
      const { tour, requests } = await generate(content);
      expect(tour.reason).toBe('invalid_answer');
      expect(requests).toBe(1);
    });

    it.each([
      ['a string', { diagram: 'graph LR; a-->b' }],
      ['malformed nodes', { diagram: { nodes: [{ name: 1 }], edges: [] } }],
      ['absent', { diagram: undefined }],
    ])('AC-16: a diagram that is %s is dropped, the overview stays', async (_name, patch) => {
      const { tour, requests } = await generate(JSON.stringify({ ...ANSWER, ...patch }));
      expect(tour.reason).toBeNull();
      expect(tour.overview.text).toContain('MARKER-ANSWER');
      expect(tour.overview.diagram).toBeNull();
      expect(requests).toBe(1);
    });
  });

  it('AC-12: parallel requests share one model call; GET says that it is running', async () => {
    let release = () => {};
    const llm = customLlm(() => new Promise<void>((resolve) => (release = resolve)));
    const { get, post } = await start({ llm });
    const { id } = await addRepo();
    await addIndex(id);
    const both = [post(id), post(id)];
    await vi.waitFor(() => expect(modelCalls(llm)).toHaveLength(1));
    expect(await get(id)).toMatchObject({ generating: true, tour: null });
    release();
    const [a, b] = await Promise.all(both);
    expect(a!.tour!.reason).toBeNull();
    expect(b).toEqual(a);
    expect(modelCalls(llm)).toHaveLength(1);
    expect((await get(id)).generating).toBe(false);
  });

  it.each([
    ['missing', undefined],
    ['with a NUL', 'a\u0000b'],
    ['above the size limit', 'x'.repeat(2 * 1024 * 1024 + 1)],
  ])('AC-27: a README that is %s does not stop the generation', async (_name, readme) => {
    const llm = tourLlm();
    const { post } = await start({ llm });
    const { 'README.md': _readme, ...rest } = FILES;
    const { id } = await addRepo(readme === undefined ? rest : { ...rest, 'README.md': readme });
    await addIndex(id);
    expect((await post(id)).tour!.reason).toBeNull();
    const { messages } = modelCalls(llm)[0]!.req as { messages: { content: string }[] };
    expect(messages[1]!.content).not.toContain('source="readme"');
  });

  it('AC-29: one log record per generation, without text of files or of the answer', async () => {
    const records: Record<string, unknown>[] = [];
    const add = (record: unknown) => void records.push(record as Record<string, unknown>);
    const log = { info: add, warn: add, error: add, debug: add };
    const generate = async (llm: unknown, id: string) => {
      const { container } = await start({ llm });
      return new OnboardingService(container).generate(workspaceId, id, log);
    };
    const { id } = await addRepo();
    await addIndex(id);
    await generate(failing('MARKER-PROVIDER'), id);
    await generate(tourLlm(), id);
    await generate(null, id);
    const none = await addRepo(null);
    await generate(tourLlm(), none.id);

    const common = { repoId: id, model: expect.any(String), durationMs: expect.any(Number) };
    const noUsage = { tokensIn: null, tokensOut: null, costUsd: null };
    expect(records).toEqual([
      { ...common, ...noUsage, result: 'skeleton', modelCalls: 1, reason: 'model_failed' },
      { ...common, result: 'tour', modelCalls: 1, tokensIn: 100, tokensOut: 50, costUsd: 0.001, reason: null },
      { ...common, ...noUsage, result: 'kept', modelCalls: 0, reason: 'no_api_key' },
      { ...common, ...noUsage, repoId: none.id, model: null, result: 'refused', modelCalls: 0, reason: 'no_clone' },
    ]);
    expect(JSON.stringify(records)).not.toContain('MARKER');
  });

  it('AC-14, AC-25, D18: a generation waits for a running refresh and uses its commit and facts', async () => {
    let release = () => {};
    let building = false;
    const depgraph = {
      buildEdges: async () => {
        building = true;
        await new Promise<void>((resolve) => (release = resolve));
        return [{ from: 'src/app.ts', to: 'src/users.ts' }];
      },
    };
    const llm = tourLlm();
    const git = new MockGitClient({ head: 'sha-b', diffNameOnly: ['src/users.ts'] });
    const { container, get, post } = await start({ llm, overrides: { depgraph, git } });
    const { id, clone } = await addRepo();
    await addIndex(id);
    await writeFile(join(clone, 'src/users.ts'), "app.get('/users/v2', list);\nexport function list() {}\n");

    const refresh = container.repoIntel.refreshIndex(id);
    await vi.waitFor(() => expect(building).toBe(true)); // the first rows of B are written
    const generation = post(id);
    await vi.waitFor(async () => expect((await get(id)).generating).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(modelCalls(llm)).toHaveLength(0);

    release();
    expect(await refresh).toMatchObject({ reason: 'incremental' });
    const { tour } = await generation;
    expect(tour!.commit).toBe('sha-b');
    expect(tour!.critical_paths[0]!.fact).toMatchObject({ routes: ['GET /users/v2'] });
  });

  it('AC-7, D18: the first index run is not waited for', async () => {
    let release = () => {};
    let building = false;
    const depgraph = {
      buildEdges: async () => {
        building = true;
        await new Promise<void>((resolve) => (release = resolve));
        return [];
      },
    };
    const { container, post } = await start({ llm: tourLlm(), overrides: { depgraph } });
    const { id } = await addRepo();
    const run = container.repoIntel.indexRepo(id);
    await vi.waitFor(() => expect(building).toBe(true));
    expect((await post(id)).tour!.reason).toBe('index_missing');
    release();
    await run;
  });
});
