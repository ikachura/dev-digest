import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MockGitClient } from '../src/adapters/mocks.js';
import { INDEXER_VERSION } from '../src/modules/repo-intel/constants.js';
import type { IndexStateUpsert } from '../src/modules/repo-intel/repository.js';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';
import type { IndexState } from '../src/modules/repo-intel/types.js';
import type { Container } from '../src/platform/container.js';
import { withTimeout } from '../src/platform/resilience.js';

/** One index run per repo at a time. Real pipeline over a tmp clone, in-memory rows. */

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

describe('index runs of one repo', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'repo-intel-lock-'));
    await mkdir(join(root, '.git', 'objects'), { recursive: true });
    await mkdir(join(root, '.git', 'refs'));
    await writeFile(join(root, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    await writeFile(join(root, 'a.ts'), 'export function alpha() { return 1; }\n');
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  /**
   * Two services over the same store, like the HTTP plugin and `container.repoIntel`.
   * `insertSymbols` blocks until its run is released; `failInsert` fails one instead.
   */
  function setup() {
    const git = new MockGitClient({ head: 'sha-1', syncedHead: 'sha-1' });
    const events: string[] = [];
    const rowsAtStamp: number[] = [];
    const releases: (() => void)[] = [];
    const store = { rows: 0, failInsert: false };
    const states = new Map<string, IndexState>();
    const repo = {
      getRepoBasics: async (id: string) => ({
        id,
        owner: 'acme',
        name: id,
        defaultBranch: 'main',
        clonePath: root,
      }),
      tryGetIndexState: async (id: string): Promise<IndexState> =>
        states.get(id) ?? {
          repoId: id,
          status: 'partial',
          filesIndexed: 1,
          filesSkipped: 0,
          durationMs: 1,
          lastIndexedSha: 'sha-1',
          indexerVersion: INDEXER_VERSION,
          updatedAt: new Date(),
        },
      touchIndexState: async () => {
        events.push('touch');
      },
      markIndexIncomplete: async () => {},
      deleteAllForRepo: async (id: string) => {
        events.push(`delete ${id}`);
        store.rows = 0;
      },
      insertSymbols: async (rows: unknown[]) => {
        await new Promise<void>((resolve) => releases.push(resolve));
        if (store.failInsert) {
          store.failInsert = false;
          throw new Error('insert failed');
        }
        store.rows += rows.length;
      },
      insertReferences: async () => {},
      replaceFileFacts: async () => {},
      replaceEdges: async () => {},
      resolveReferences: async () => {},
      replaceFileRank: async () => {},
      getRepoMapCandidates: async () => [],
      deleteRepoMapCache: async () => {},
      putRepoMapCache: async () => {},
      upsertIndexState: async (row: IndexStateUpsert) => {
        events.push(`stamp ${row.repoId} ${row.status}`);
        rowsAtStamp.push(store.rows);
        const previous = await repo.tryGetIndexState(row.repoId);
        states.set(row.repoId, { ...previous, ...row });
      },
    };
    const container = {
      git,
      db: {},
      depgraph: { buildEdges: async () => [] },
      tokenizer: { count: (text: string) => text.length },
    } as unknown as Container;
    const make = () => {
      const service = new RepoIntelService(container);
      (service as unknown as { repo: unknown }).repo = repo;
      return service;
    };
    /** Release the oldest blocked insert once a run has reached it. */
    const release = async () => {
      while (releases.length === 0) await settle();
      releases.shift()!();
    };
    return { git, events, rowsAtStamp, releases, store, make, release };
  }

  it('a second resync waits for the first, across service instances, then fetches again', async () => {
    const s = setup();
    const first = s.make().resyncRepo('r1');
    while (s.releases.length === 0) await settle(); // the first run has deleted the rows

    const second = s.make().resyncRepo('r1');
    await settle();
    expect(s.events).toEqual(['delete r1']);
    expect(s.git.syncs).toHaveLength(1);

    await s.release();
    await first;
    const result = await second;

    // Newest code: the second run fetched after the first ended. The index is `full` by then.
    expect(s.git.syncs).toHaveLength(2);
    expect(result.reason).toBe('sha_unchanged');
    expect(s.events).toEqual(['delete r1', 'stamp r1 full', 'touch']);
    expect(s.rowsAtStamp).toEqual([1]);
  });

  it('excludes different run kinds from each other', async () => {
    const s = setup();
    const service = s.make();
    const resync = service.resyncRepo('r1');
    while (s.releases.length === 0) await settle();
    const full = service.indexRepo('r1');
    const refresh = service.refreshIndex('r1');
    await settle();
    expect(s.events).toEqual(['delete r1']);

    await s.release();
    await resync;
    await s.release();
    await Promise.all([full, refresh]);
    expect(s.events).toEqual([
      'delete r1',
      'stamp r1 full',
      'delete r1',
      'stamp r1 full',
      'touch',
    ]);
  });

  it('requests made while one is already waiting share that run', async () => {
    const s = setup();
    const first = s.make().resyncRepo('r1');
    while (s.releases.length === 0) await settle();
    const queued = [s.make(), s.make(), s.make()].map((service) => service.resyncRepo('r1'));
    await s.release();
    await Promise.all([first, ...queued]);
    expect(s.git.syncs).toHaveLength(2);
  });

  it('follows the real run after its job wrapper timed out', async () => {
    const s = setup();
    const run = s.make().resyncRepo('r1');
    while (s.releases.length === 0) await settle();
    await expect(withTimeout(run, 5)).rejects.toThrow('timed out');

    const second = s.make().resyncRepo('r1');
    await settle();
    expect(s.events).toEqual(['delete r1']);

    await s.release();
    await second;
    expect(s.events).toEqual(['delete r1', 'stamp r1 full', 'touch']);
  });

  it('a failed run rejects for its caller but does not block the next one', async () => {
    const s = setup();
    s.store.failInsert = true;
    const first = s.make().indexRepo('r1');
    const failed = expect(first).rejects.toThrow('insert failed');
    while (s.releases.length === 0) await settle();
    const second = s.make().resyncRepo('r1');
    await s.release();
    await failed;
    await s.release();
    await expect(second).resolves.toMatchObject({ status: 'full' });
  });

  it('does not make other repos wait', async () => {
    const s = setup();
    const a = s.make().resyncRepo('r1');
    while (s.releases.length === 0) await settle();
    const b = s.make().resyncRepo('r2');
    while (s.releases.length < 2) await settle();
    expect(s.events).toEqual(['delete r1', 'delete r2']);
    await s.release();
    await s.release();
    await Promise.all([a, b]);
  });

  it('AC-14, AC-25 (SPEC-02 D18): readStable waits for the running index run, and the next run waits for the read', async () => {
    const s = setup();
    const service = s.make();
    const run = service.indexRepo('r1');
    while (s.releases.length === 0) await settle();

    let finishRead = () => {};
    const read = service.readStable('r1', async () => {
      s.events.push('read');
      await new Promise<void>((resolve) => (finishRead = resolve));
      return 'facts';
    });
    const next = service.refreshIndex('r1');
    await settle();
    expect(s.events).toEqual(['delete r1']);

    await s.release();
    await run;
    await settle();
    expect(s.events).toEqual(['delete r1', 'stamp r1 full', 'read']);

    finishRead();
    await expect(read).resolves.toBe('facts');
    await next;
    expect(s.events).toEqual(['delete r1', 'stamp r1 full', 'read', 'touch']);
  });

  it('AC-14, AC-25 (SPEC-02 D18): readStable reads without a place after waitMs, and only once; an error reaches its caller', async () => {
    const s = setup();
    const service = s.make();
    const run = service.indexRepo('r1');
    while (s.releases.length === 0) await settle();
    let reads = 0;
    const read = async () => (reads += 1);
    await expect(service.readStable('r1', read, { waitMs: 5 })).resolves.toBe(1);
    expect(s.events).toEqual(['delete r1']); // the run is still going

    await s.release();
    await run;
    await settle();
    expect(reads).toBe(1);
    await expect(
      service.readStable('r1', async () => {
        throw new Error('no facts');
      }),
    ).rejects.toThrow('no facts');
    await expect(service.refreshIndex('r1')).resolves.toMatchObject({ reason: 'sha_unchanged' });
  });
});
