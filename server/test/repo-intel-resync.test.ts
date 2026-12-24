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
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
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

describe('RepoIntelService.resyncRepo', () => {
  it('fetches the default branch, then delegates to the incremental indexer', async () => {
    const git = new MockGitClient({ head: 'sha-1', syncedHead: 'sha-1' });
    const { service, touched, upserts } = makeService({
      basics: { id: 'r1', owner: 'acme', name: 'app', defaultBranch: 'develop', clonePath: '/mock/clone' },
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
      basics: { id: 'r1', owner: 'acme', name: 'app', defaultBranch: 'main', clonePath: '/mock/clone' },
      git,
    });

    const result = await service.resyncRepo('r1');

    expect(result.status).toBe('degraded');
    expect(result.reason).toMatch(/^sync_failed:/);
  });
});
