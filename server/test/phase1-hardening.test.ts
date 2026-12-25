import { describe, it, expect, afterAll, afterEach, vi } from 'vitest';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { AppError } from '../src/platform/errors.js';
import { RunBus } from '../src/platform/sse.js';
import { LocalSecretsProvider } from '../src/adapters/secrets/local.js';
import { ReviewService } from '../src/modules/reviews/service.js';
import type { ReviewRepository } from '../src/modules/reviews/repository.js';
import type { Container } from '../src/platform/container.js';

/**
 * Phase-1 hardening — no-DB unit tests (postgres-js connects lazily, so these
 * run without Docker). Workspace-scoping + polling 400 are DB-backed and live
 * in workspace-scoping.it.test.ts.
 */
const config = loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' } as NodeJS.ProcessEnv);

describe('F1 — global error handler', () => {
  it('hides the message of an unknown 500 error', async () => {
    const app = await buildApp({ config });
    app.get('/__boom', async () => {
      throw new Error('connect ECONNREFUSED 10.0.0.5:5432 (select * from secrets)');
    });
    const res = await app.inject({ method: 'GET', url: '/__boom' });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: { code: 'internal_error', message: 'Internal error' } });
    expect(res.payload).not.toContain('ECONNREFUSED');
    await app.close();
  });

  it('keeps AppError status + message', async () => {
    const app = await buildApp({ config });
    app.get('/__app', async () => {
      throw new AppError('github_unavailable', 'Connect a GitHub token.', 400);
    });
    const res = await app.inject({ method: 'GET', url: '/__app' });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatchObject({ code: 'github_unavailable', message: 'Connect a GitHub token.' });
    await app.close();
  });

  it("keeps a framework 4xx error's message (e.g. malformed JSON)", async () => {
    const app = await buildApp({ config });
    const res = await app.inject({
      method: 'POST',
      url: '/settings/test-connection',
      headers: { 'content-type': 'application/json' },
      payload: '{not json',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('request_error');
    expect(res.json().error.message).not.toBe('Internal error');
    await app.close();
  });
});

describe('F2 — POST /pulls/:id/review body schema', () => {
  const prId = '00000000-0000-4000-8000-000000000001';

  it('rejects a non-uuid agentId with 422 before the handler', async () => {
    const app = await buildApp({ config });
    const res = await app.inject({
      method: 'POST',
      url: `/pulls/${prId}/review`,
      payload: { agentId: 'not-a-uuid' },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('validation_error');
    await app.close();
  });

  it('rejects a non-boolean `all` with 422', async () => {
    const app = await buildApp({ config });
    const res = await app.inject({
      method: 'POST',
      url: `/pulls/${prId}/review`,
      payload: { all: 'yes' },
    });
    expect(res.statusCode).toBe(422);
    await app.close();
  });
});

describe('S2 — RunBus evicts completed runs', () => {
  afterEach(() => vi.useRealTimers());

  it('keeps the buffer for late subscribers, then drops it after the TTL', () => {
    vi.useFakeTimers();
    const bus = new RunBus(60_000);
    bus.publish('r1', 'info', 'hello');
    bus.complete('r1');

    // Within the TTL a late subscriber still replays the buffer.
    expect(bus.hasBuffer('r1')).toBe(true);
    expect(bus.isComplete('r1')).toBe(true);
    const seen: string[] = [];
    bus.subscribe('r1', (e) => seen.push(e.msg))();
    expect(seen).toEqual(['hello']);

    vi.advanceTimersByTime(59_999);
    expect(bus.hasBuffer('r1')).toBe(true);

    vi.advanceTimersByTime(1);
    expect(bus.hasBuffer('r1')).toBe(false);
    expect(bus.isComplete('r1')).toBe(false);
    expect(bus.buffer('r1')).toEqual([]);
    // seq restarts after eviction (the seq map entry was dropped too).
    expect(bus.publish('r1', 'info', 'again').seq).toBe(1);
  });

  it('re-completing restarts the eviction timer', () => {
    vi.useFakeTimers();
    const bus = new RunBus(1_000);
    bus.publish('r2', 'info', 'x');
    bus.complete('r2');
    vi.advanceTimersByTime(800);
    bus.complete('r2'); // e.g. cancel after done
    vi.advanceTimersByTime(800);
    expect(bus.hasBuffer('r2')).toBe(true);
    vi.advanceTimersByTime(200);
    expect(bus.hasBuffer('r2')).toBe(false);
  });

  it('does not touch runs that are still in flight', () => {
    vi.useFakeTimers();
    const bus = new RunBus(1_000);
    bus.publish('live', 'info', 'working');
    bus.publish('done', 'info', 'finished');
    bus.complete('done');
    vi.advanceTimersByTime(5_000);
    expect(bus.hasBuffer('live')).toBe(true);
    expect(bus.hasBuffer('done')).toBe(false);
  });
});

describe('S2 — cancel keeps a live run intact until its executor finishes', () => {
  function cancelService(bus: RunBus) {
    const container = { db: {}, agentsRepo: {}, runBus: bus, config: { contextFolders: ['specs'] } } as unknown as Container;
    const service = new ReviewService(container);
    const repo = {
      getRunStatus: async () => 'running',
      cancelRunIfRunning: async () => undefined,
    } as unknown as ReviewRepository;
    (service as unknown as { repo: ReviewRepository }).repo = repo;
    return service;
  }
  afterEach(() => vi.useRealTimers());

  it('live run: ends streams now, keeps cancel flag + buffer past the TTL', async () => {
    vi.useFakeTimers();
    const bus = new RunBus(1_000);
    bus.begin('r');
    bus.publish('r', 'info', 'before cancel');
    const done = vi.fn();
    bus.onDone('r', done);

    await cancelService(bus).cancelRun('ws', 'r');
    expect(done).toHaveBeenCalledOnce(); // UI reacts immediately
    expect(bus.isCancelled('r')).toBe(true); // executor still sees the flag

    vi.advanceTimersByTime(5_000); // executor busy > TTL: nothing evicted
    expect(bus.buffer('r').map((e) => e.msg)).toEqual(['before cancel', 'Cancellation requested — stopping…']);

    bus.publish('r', 'error', 'Run cancelled by user');
    expect(bus.buffer('r').at(-1)!.seq).toBe(3); // same buffer, seq continues
    bus.complete('r'); // executor finishes → eviction starts now
    expect(bus.isActive('r')).toBe(false);
    vi.advanceTimersByTime(1_001);
    expect(bus.hasBuffer('r')).toBe(false);
  });

  it('orphaned run (no executor here): completes and schedules eviction', async () => {
    vi.useFakeTimers();
    const bus = new RunBus(1_000);
    await cancelService(bus).cancelRun('ws', 'orphan');
    expect(bus.isComplete('orphan')).toBe(true);
    vi.advanceTimersByTime(1_001);
    expect(bus.hasBuffer('orphan')).toBe(false);
  });

  it('subscribeIfKnown never re-creates state for an evicted run', () => {
    const bus = new RunBus();
    expect(bus.subscribeIfKnown('gone', () => undefined)).toBeNull();
    expect(bus.hasBuffer('gone')).toBe(false);
    bus.begin('fresh'); // live run before its first event is known
    expect(bus.subscribeIfKnown('fresh', () => undefined)).toBeTypeOf('function');
  });
});

describe('S2 — ReviewService.runStreamState', () => {
  function serviceWith(status: string | null | undefined, bus = new RunBus()) {
    const container = { db: {}, agentsRepo: {}, runBus: bus, config: { contextFolders: ['specs'] } } as unknown as Container;
    const service = new ReviewService(container);
    const repo = { getRunStatus: async () => status } as unknown as ReviewRepository;
    (service as unknown as { repo: ReviewRepository }).repo = repo;
    return { service, bus };
  }

  it('404 for a run outside the workspace', async () => {
    const { service } = serviceWith(undefined);
    await expect(service.runStreamState('ws', 'r')).rejects.toMatchObject({ statusCode: 404 });
  });

  it("'ended' for a finished run whose buffer was evicted", async () => {
    const { service } = serviceWith('done');
    await expect(service.runStreamState('ws', 'r')).resolves.toBe('ended');
  });

  it("'live' for a finished run still in the buffer (replay)", async () => {
    const bus = new RunBus();
    bus.publish('r', 'info', 'x');
    bus.complete('r');
    const { service } = serviceWith('done', bus);
    await expect(service.runStreamState('ws', 'r')).resolves.toBe('live');
  });

  it("'live' for a running run even before its first event", async () => {
    const { service } = serviceWith('running');
    await expect(service.runStreamState('ws', 'r')).resolves.toBe('live');
  });
});

describe('S3 — LocalSecretsProvider writes atomically with 0600', () => {
  const dirs: string[] = [];
  afterAll(async () => {
    for (const d of dirs) await rm(d, { recursive: true, force: true });
  });

  async function freshDir() {
    const d = await mkdtemp(join(tmpdir(), 'dd-secrets-'));
    dirs.push(d);
    return d;
  }

  it('creates the dir 0700 and the file 0600, leaving no temp files', async () => {
    const root = await freshDir();
    const dir = join(root, 'nested', '.devdigest');
    const file = join(dir, 'secrets.json');
    const p = new LocalSecretsProvider(file, {});
    await p.set('GITHUB_TOKEN', 'ghp_test');

    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect((await stat(dir)).mode & 0o777).toBe(0o700);
    expect(await readdir(dir)).toEqual(['secrets.json']);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ GITHUB_TOKEN: 'ghp_test' });
    expect(await new LocalSecretsProvider(file, {}).get('GITHUB_TOKEN')).toBe('ghp_test');
  });

  it("tightens an existing ~/.devdigest dir, never a user-chosen parent", async () => {
    const root = await freshDir();
    const own = join(root, '.devdigest');
    await mkdir(own, { mode: 0o755 });
    await chmod(own, 0o755);
    await new LocalSecretsProvider(join(own, 'secrets.json'), {}).set('GITHUB_TOKEN', 'x');
    expect((await stat(own)).mode & 0o777).toBe(0o700);

    const custom = join(root, 'home-like');
    await mkdir(custom);
    await chmod(custom, 0o755);
    await new LocalSecretsProvider(join(custom, 'secrets.json'), {}).set('GITHUB_TOKEN', 'x');
    expect((await stat(custom)).mode & 0o777).toBe(0o755);
  });

  it('tightens a pre-existing world-readable file to 0600 and replaces it whole', async () => {
    const dir = await freshDir();
    const file = join(dir, 'secrets.json');
    await writeFile(file, '{"OPENAI_API_KEY":"old"}', { mode: 0o644 });
    const p = new LocalSecretsProvider(file, {});
    await p.set('OPENROUTER_API_KEY', 'or-test');

    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
      OPENAI_API_KEY: 'old',
      OPENROUTER_API_KEY: 'or-test',
    });
    expect((await readdir(dir)).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('never leaves a partial target: a failed write keeps the old file intact', async () => {
    const dir = await freshDir();
    const file = join(dir, 'secrets.json');
    await writeFile(file, '{"OPENAI_API_KEY":"old"}\n', { mode: 0o600 });
    const p = new LocalSecretsProvider(file, {});
    // A value that can't be serialised makes writeFile's input throw before rename.
    const bad = { toJSON() { throw new Error('boom'); } } as unknown as string;
    await expect(p.set('OPENAI_API_KEY', bad)).rejects.toThrow('boom');
    expect(await readFile(file, 'utf8')).toBe('{"OPENAI_API_KEY":"old"}\n');
    expect((await readdir(dir)).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });
});
