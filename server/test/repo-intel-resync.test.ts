/**
 * Manual resync — `RepoIntelService.resyncRepo`.
 *
 * Resync = fetch latest from origin (advance the clone), THEN delegate to the
 * incremental indexer. These tests assert the WIRING:
 *   - git.sync is called with the repo's `default_branch` before indexing
 *     (a resync, never a re-clone),
 *   - it degrades (never throws) when there's no clone or the fetch fails,
 *   - an index that is not `full` is rebuilt in full, even on an unchanged SHA.
 *
 * The incremental slice itself is covered by indexer-pipeline.test.ts, so the
 * happy path here takes the cheap `sha_unchanged` branch — it exercises the
 * sync→delegate handoff without re-running the parse.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';
import { MockGitClient } from '../src/adapters/mocks.js';
import { INDEXER_VERSION } from '../src/modules/repo-intel/constants.js';
import type { IndexStateUpsert, RepoIntelRepository } from '../src/modules/repo-intel/repository.js';
import type { IndexState } from '../src/modules/repo-intel/types.js';
import type { Container } from '../src/platform/container.js';

interface Basics {
  id: string;
  owner: string;
  name: string;
  defaultBranch: string;
  clonePath: string | null;
}

/** Build a service with a stubbed repository (no DB) + a MockGitClient. */
function makeService(opts: { basics: Basics | null; state?: IndexState | null; git: MockGitClient }) {
  let state = opts.state ?? null;
  const touched = { n: 0 };
  const upserts: IndexStateUpsert[] = [];
  const repo = {
    getRepoBasics: async () => opts.basics,
    tryGetIndexState: async () => state,
    touchIndexState: async () => {
      touched.n += 1;
      if (state) state = { ...state, updatedAt: new Date() };
    },
    // Full-index writes.
    markIndexIncomplete: async () => {
      if (state?.status === 'full') state = { ...state, status: 'partial' };
    },
    deleteAllForRepo: async () => {},
    insertSymbols: async () => {},
    insertReferences: async () => {},
    replaceFileFacts: async () => {},
    replaceEdges: async () => {},
    resolveReferences: async () => {},
    replaceFileRank: async () => {},
    getRepoMapCandidates: async () => [],
    deleteRepoMapCache: async () => {},
    putRepoMapCache: async () => {},
    upsertIndexState: async (row: IndexStateUpsert) => {
      upserts.push(row);
    },
  } as unknown as RepoIntelRepository;

  const container = {
    git: opts.git,
    db: {}, // never queried — service.repo is overridden below
    depgraph: { buildEdges: async () => [] },
    tokenizer: { count: (text: string) => Math.ceil(text.length / 4) },
  } as unknown as Container;

  const service = new RepoIntelService(container);
  (service as unknown as { repo: RepoIntelRepository }).repo = repo;
  return { service, touched, upserts };
}

function stateAt(sha: string, status: IndexState['status'] = 'full'): IndexState {
  return {
    repoId: 'r1',
    status,
    filesIndexed: 3,
    filesSkipped: 0,
    durationMs: 1,
    lastIndexedSha: sha,
    indexerVersion: INDEXER_VERSION,
    updatedAt: new Date(),
  };
}

/** What git needs to accept a folder as a repository. A detached HEAD names no branch. */
const DETACHED = '0123456789abcdef0123456789abcdef01234567\n';
async function makeCheckout(root: string, head = DETACHED) {
  await mkdir(join(root, '.git', 'objects'), { recursive: true });
  await mkdir(join(root, '.git', 'refs'), { recursive: true });
  await writeFile(join(root, '.git', 'HEAD'), head);
}

let checkout: string;
beforeAll(async () => {
  checkout = await mkdtemp(join(tmpdir(), 'repo-intel-checkout-'));
  await makeCheckout(checkout);
});
afterAll(() => rm(checkout, { recursive: true, force: true }));

describe('RepoIntelService.resyncRepo', () => {
  it('fetches the default branch, then delegates to the incremental indexer', async () => {
    const git = new MockGitClient({ head: 'sha-1', syncedHead: 'sha-1' });
    const { service, touched, upserts } = makeService({
      basics: { id: 'r1', owner: 'acme', name: 'app', defaultBranch: 'develop', clonePath: checkout },
      state: stateAt('sha-1'),
      git,
    });

    const result = await service.resyncRepo('r1');

    // Resync advanced the clone against the repo's own default branch…
    expect(git.syncs).toHaveLength(1);
    expect(git.syncs[0]!.branch).toBe('develop');
    // …and the incremental pass ran (sha unchanged → touched, no error).
    expect(result.reason).toBe('sha_unchanged');
    expect(touched.n).toBe(1);
    // …without re-indexing a full index.
    expect(upserts).toHaveLength(0);
  });

  it.each(['partial', 'failed', 'degraded'] as const)(
    'rebuilds a %s index in full even when the SHA is unchanged',
    async (status) => {
      const root = await mkdtemp(join(tmpdir(), 'repo-intel-resync-'));
      try {
        await makeCheckout(root);
        await writeFile(join(root, 'a.ts'), 'export function alpha() { return 1; }\n');
        const git = new MockGitClient({ head: 'sha-1', syncedHead: 'sha-1' });
        const { service, touched, upserts } = makeService({
          basics: { id: 'r1', owner: 'acme', name: 'app', defaultBranch: 'main', clonePath: root },
          state: stateAt('sha-1', status),
          git,
        });

        const result = await service.resyncRepo('r1');

        expect(git.syncs).toHaveLength(1);
        expect(result).toMatchObject({ status: 'full', filesIndexed: 1 });
        expect(touched.n).toBe(0);
        expect(upserts).toHaveLength(1);
        expect(upserts[0]).toMatchObject({ status: 'full', lastIndexedSha: 'sha-1' });
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    },
  );

  it('a rebuild that dies midway leaves a repairable partial state, updatedAt unchanged', async () => {
    const root = await mkdtemp(join(tmpdir(), 'repo-intel-resync-'));
    try {
      await makeCheckout(root);
      await writeFile(join(root, 'a.ts'), 'export function alpha() { return 1; }\n');
      const git = new MockGitClient({ head: 'sha-1', syncedHead: 'sha-1' });
      const { service, upserts } = makeService({
        basics: { id: 'r1', owner: 'acme', name: 'app', defaultBranch: 'main', clonePath: root },
        state: stateAt('sha-1'),
        git,
      });
      const repo = (service as unknown as { repo: RepoIntelRepository }).repo;
      const before = await repo.tryGetIndexState('r1');
      const insertSymbols = repo.insertSymbols;
      repo.insertSymbols = async () => {
        throw new Error('process died');
      };
      await expect(service.indexRepo('r1')).rejects.toThrow('process died');
      expect(await repo.tryGetIndexState('r1')).toEqual({ ...before, status: 'partial' });

      repo.insertSymbols = insertSymbols;
      expect(await service.resyncRepo('r1')).toMatchObject({ status: 'full', filesIndexed: 1 });
      expect(upserts).toHaveLength(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('degrades to no_clone WITHOUT fetching when the repo is not cloned', async () => {
    const git = new MockGitClient({});
    const { service } = makeService({
      basics: { id: 'r1', owner: 'acme', name: 'app', defaultBranch: 'main', clonePath: null },
      git,
    });

    const result = await service.resyncRepo('r1');

    expect(result.status).toBe('degraded');
    expect(result.reason).toBe('no_clone');
    expect(git.syncs).toHaveLength(0);
  });

  it('degrades to sync_failed (never throws) when the fetch errors', async () => {
    const git = new MockGitClient({});
    git.sync = async () => {
      throw new Error('network down');
    };
    const { service } = makeService({
      basics: { id: 'r1', owner: 'acme', name: 'app', defaultBranch: 'main', clonePath: checkout },
      git,
    });

    const result = await service.resyncRepo('r1');

    expect(result.status).toBe('degraded');
    expect(result.reason).toMatch(/^sync_failed:/);
  });
});

describe('RepoIntelService.syncClone', () => {
  const basics = { id: 'r1', owner: 'acme', name: 'app', defaultBranch: 'main' };

  async function withClone(head: string, test: (root: string) => Promise<void>) {
    const root = await mkdtemp(join(tmpdir(), 'repo-intel-sync-'));
    try {
      await makeCheckout(root, head);
      await test(root);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }

  it.each([
    ['ref: refs/heads/trunk\n', 'trunk'],
    ['ref: refs/heads/release/2.x\n', 'release/2.x'],
    // Detached, or a name git could read as an option or a refspec.
    [DETACHED, 'main'],
    ['ref: refs/heads/--upload-pack=touch\n', 'main'],
    ['ref: refs/heads/+x:y\n', 'main'],
    ['ref: refs/heads/a:b\n', 'main'],
  ])('HEAD %j → syncs %s', async (head, branch) => {
    await withClone(head, async (clonePath) => {
      const git = new MockGitClient({ syncedHead: 'sha-2' });
      const { service } = makeService({ basics: { ...basics, clonePath }, git });
      expect(await service.syncClone('r1')).toEqual({ head: 'sha-2' });
      expect(git.syncs.map((s) => s.branch)).toEqual([branch]);
      await service.readStable('r1', async () => undefined); // the index run is done with the folder
    });
  });

  // Git run in such a folder uses the repository around it, and a sync is a hard reset.
  it.each([
    ['a folder that is gone', (root: string) => rm(root, { recursive: true })],
    ['no .git', (root: string) => rm(join(root, '.git'), { recursive: true })],
    ['an empty .git', async (root: string) => {
      await rm(join(root, '.git'), { recursive: true });
      await mkdir(join(root, '.git'));
    }],
    ['no HEAD', (root: string) => rm(join(root, '.git', 'HEAD'))],
    ['an empty HEAD', (root: string) => writeFile(join(root, '.git', 'HEAD'), '')],
    ['a HEAD that is no ref', (root: string) => writeFile(join(root, '.git', 'HEAD'), 'garbage\n')],
    ['no objects', (root: string) => rm(join(root, '.git', 'objects'), { recursive: true })],
    ['no refs', (root: string) => rm(join(root, '.git', 'refs'), { recursive: true })],
  ])('%s: git is never called', async (_name, damage) => {
    await withClone('ref: refs/heads/trunk\n', async (clonePath) => {
      await damage(clonePath);
      const git = new MockGitClient({ syncedHead: 'sha-2' });
      const { service, touched, upserts } = makeService({ basics: { ...basics, clonePath }, git });
      await expect(service.syncClone('r1')).rejects.toThrow('no local clone');
      expect(await service.resyncRepo('r1')).toMatchObject({ status: 'degraded', reason: 'no_clone' });
      expect(git.syncs).toHaveLength(0);
      expect([touched.n, upserts.length]).toEqual([0, 0]);
    });
  });

  it('a resync uses the same branch', async () => {
    await withClone('ref: refs/heads/trunk\n', async (clonePath) => {
      const git = new MockGitClient({ head: 'sha-1', syncedHead: 'sha-1' });
      const { service } = makeService({ basics: { ...basics, clonePath }, state: stateAt('sha-1'), git });
      await service.resyncRepo('r1');
      expect(git.syncs.map((s) => s.branch)).toEqual(['trunk']);
    });
  });

  it('rejects without a clone and when the fetch fails, and the next run still starts', async () => {
    const git = new MockGitClient({ syncedHead: 'sha-2' });
    const none = makeService({ basics: { ...basics, clonePath: null }, git });
    await expect(none.service.syncClone('r1')).rejects.toThrow('no local clone');
    expect(git.syncs).toHaveLength(0);

    const { service } = makeService({ basics: { ...basics, clonePath: checkout }, git });
    const sync = git.sync.bind(git);
    git.sync = async () => {
      throw new Error('network down');
    };
    await expect(service.syncClone('r1')).rejects.toThrow('network down');
    git.sync = sync;
    expect(await service.syncClone('r1')).toEqual({ head: 'sha-2' });
  });

  it.each([
    ['full', 'sha-1', { touched: 1, fullRuns: 0 }], // same commit: the incremental run only touches the row
    ['partial', 'sha-1', { touched: 1, fullRuns: 0 }], // not rebuilt again and again
    ['partial', 'sha-0', { touched: 0, fullRuns: 1 }],
  ] as const)('a %s index at %s is updated before anything queued after the sync', async (status, indexed, expected) => {
    const git = new MockGitClient({ head: 'sha-1', syncedHead: 'sha-1' });
    const { service, touched, upserts } = makeService({
      basics: { ...basics, clonePath: checkout },
      state: stateAt(indexed, status),
      git,
    });
    const syncing = service.syncClone('r1');
    const seen = await service.readStable('r1', async () => ({
      touched: touched.n,
      fullRuns: upserts.length,
    }));
    expect(seen).toEqual(expected);
    await syncing;
  });

  it('reports a failed index run, and starts none after a failed fetch', async () => {
    const git = new MockGitClient({ head: 'sha-1', syncedHead: 'sha-1' });
    const { service } = makeService({ basics: { ...basics, clonePath: checkout }, git });
    const stored = (service as unknown as { repo: { tryGetIndexState: () => Promise<unknown> } }).repo;
    let asked = 0;
    stored.tryGetIndexState = async () => {
      asked += 1;
      throw new Error('db down');
    };
    const errors: unknown[] = [];
    await service.syncClone('r1', (err) => errors.push(err));
    await service.readStable('r1', async () => undefined);
    expect(errors.map(String)).toEqual(['Error: db down']);

    asked = 0;
    git.sync = async () => {
      throw new Error('network down');
    };
    await expect(service.syncClone('r1')).rejects.toThrow('network down');
    await service.readStable('r1', async () => undefined);
    expect(asked).toBe(0);
  });

  it('waits for a running run of the same repo; two waiting syncs share one fetch', async () => {
    const git = new MockGitClient({ head: 'sha-1', syncedHead: 'sha-1' });
    const { service, touched } = makeService({
      basics: { ...basics, clonePath: checkout },
      state: stateAt('sha-1'),
      git,
    });
    const sync = git.sync.bind(git);
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    git.sync = async (...args) => {
      await gate;
      return sync(...args);
    };
    const running = service.resyncRepo('r1');
    await new Promise((r) => setTimeout(r, 20)); // the resync has started
    const both = [service.syncClone('r1'), service.syncClone('r1')];
    await new Promise((r) => setTimeout(r, 20));
    expect(git.syncs).toHaveLength(0);
    release();
    await Promise.all([running, ...both]);
    expect(git.syncs).toHaveLength(2); // the resync's own and one for both syncs
    await service.readStable('r1', async () => undefined);
    expect(touched.n).toBe(2); // and as many index runs
  });
});
