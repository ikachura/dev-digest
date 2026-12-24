import { describe, expect, it, vi } from 'vitest';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';
import { INDEXER_VERSION, MAX_CALLERS_PER_SYMBOL } from '../src/modules/repo-intel/constants.js';
import type {
  FullSymbolRow,
  IndexerFileFactsRow,
  ResolvedCallerRow,
} from '../src/modules/repo-intel/repository.js';
import type { IndexState } from '../src/modules/repo-intel/types.js';

/** `RepoIntelService.getBlastRadius` with a stubbed repository: no DB, no clone. */

function state(over: Partial<IndexState> = {}): IndexState {
  return {
    repoId: 'r1',
    status: 'full',
    filesIndexed: 3,
    filesSkipped: 0,
    durationMs: 1,
    lastIndexedSha: 'sha-1',
    indexerVersion: INDEXER_VERSION,
    updatedAt: new Date(),
    ...over,
  };
}

const sym = (path: string, name: string, line = 1): FullSymbolRow => ({
  path,
  name,
  kind: 'function',
  line,
  endLine: null,
  exported: true,
  signature: null,
});

const ref = (fromPath: string, toSymbol: string, line = 1, rank = 0): ResolvedCallerRow => ({
  fromPath,
  toSymbol,
  line,
  rank,
});

function makeService(opts: {
  flag?: boolean;
  state?: IndexState | null;
  symbols?: FullSymbolRow[];
  callers?: ResolvedCallerRow[];
  facts?: IndexerFileFactsRow[];
  clonePath?: string | null;
}) {
  const codeIndex = {
    symbols: vi.fn(async () => [{ path: 'src/a.ts', name: 'A', kind: 'function', line: 1 }]),
    references: vi.fn(async () => [{ fromPath: 'src/b.ts', toSymbol: 'A', line: 7 }]),
  };
  const repo = {
    tryGetIndexState: vi.fn(async () => opts.state ?? null),
    getRepoBasics: vi.fn(async () => ({
      id: 'r1',
      owner: 'acme',
      name: 'app',
      defaultBranch: 'main',
      clonePath: opts.clonePath === undefined ? '/nonexistent/clone' : opts.clonePath,
    })),
    getSymbolRows: async (_repoId: string, paths: string[]) =>
      (opts.symbols ?? []).filter((s) => paths.includes(s.path)),
    getResolvedCallers: async (_repoId: string, _files: string[], names: string[]) =>
      (opts.callers ?? []).filter((c) => names.includes(c.toSymbol)),
    getFileFacts: async (_repoId: string, files: string[]) =>
      (opts.facts ?? []).filter((f) => files.includes(f.filePath)),
  };
  const service = new RepoIntelService({
    config: { repoIntelEnabled: opts.flag ?? true },
    db: {},
    codeIndex,
  } as never);
  (service as unknown as { repo: unknown }).repo = repo;
  return { service, repo, codeIndex };
}

describe('getBlastRadius — persistent index', () => {
  it('caps callers per symbol and keeps uncapped totals, files and facts', async () => {
    const callers = [
      ...Array.from({ length: 25 }, (_, i) =>
        ref(`src/caller-${String(i).padStart(2, '0')}.ts`, 'A', 5, 100 - i),
      ),
      ref('src/x.ts', 'B', 1, 0.1),
      ref('src/y.ts', 'B', 1, 0.2),
      ref('src/z.ts', 'B', 1, 0.3),
    ];
    const { service, repo } = makeService({
      state: state(),
      symbols: [sym('src/a.ts', 'A'), sym('src/a.ts', 'B', 9)],
      callers,
      facts: [{ filePath: 'src/caller-24.ts', endpoints: ['GET /last'], crons: [] }],
    });
    const result = await service.getBlastRadius('r1', ['src/a.ts']);

    const via = (name: string) => result.callers.filter((c) => c.viaSymbol === name);
    expect(via('A')).toHaveLength(MAX_CALLERS_PER_SYMBOL);
    expect(via('A')[0]!.file).toBe('src/caller-00.ts');
    expect(via('A').map((c) => c.file)).not.toContain('src/caller-24.ts');
    expect(via('B').map((c) => c.file)).toEqual(['src/z.ts', 'src/y.ts', 'src/x.ts']);

    const stats = new Map(result.symbolStats!.map((s) => [s.viaSymbol, s]));
    expect(stats.get('A')!.callersTotal).toBe(25);
    expect(stats.get('A')!.callerFiles).toHaveLength(25);
    expect(stats.get('B')!.callersTotal).toBe(3);
    expect(result.factsByFile!['src/caller-24.ts']!.endpoints).toEqual(['GET /last']);

    expect(result.degraded).toBe(false);
    expect(result.reason).toBeUndefined();
    expect(result.indexedSha).toBe('sha-1');
    expect(repo.tryGetIndexState).toHaveBeenCalledTimes(1);
  });

  it('handles symbols named like Object.prototype members', async () => {
    const { service } = makeService({
      state: state(),
      symbols: [sym('src/a.ts', 'constructor'), sym('src/a.ts', '__proto__', 2)],
      callers: [ref('src/b.ts', 'constructor'), ref('src/b.ts', '__proto__', 3)],
    });
    const result = await service.getBlastRadius('r1', ['src/a.ts']);
    expect(result.symbolStats).toEqual([
      { viaSymbol: 'constructor', callersTotal: 1, callerFiles: ['src/b.ts'] },
      { viaSymbol: '__proto__', callersTotal: 1, callerFiles: ['src/b.ts'] },
    ]);
  });

  it('keeps the lowest line of a caller whatever the row order', async () => {
    const rows = [ref('src/b.ts', 'A', 30), ref('src/b.ts', 'A', 12), ref('src/b.ts', 'A', 21)];
    for (const callers of [rows, [...rows].reverse()]) {
      const { service } = makeService({
        state: state(),
        symbols: [sym('src/a.ts', 'A'), sym('src/b.ts', 'handler', 10)],
        callers,
      });
      const result = await service.getBlastRadius('r1', ['src/a.ts']);
      expect(result.callers).toEqual([
        { file: 'src/b.ts', symbol: 'handler', viaSymbol: 'A', line: 12, rank: 0 },
      ]);
    }
  });

  it('orders equal ranks by file, then line', async () => {
    const { service } = makeService({
      state: state(),
      symbols: [sym('src/a.ts', 'A'), sym('src/b.ts', 'one', 1), sym('src/b.ts', 'two', 10)],
      callers: [ref('src/c.ts', 'A', 1), ref('src/b.ts', 'A', 11), ref('src/b.ts', 'A', 2)],
    });
    const result = await service.getBlastRadius('r1', ['src/a.ts']);
    expect(result.callers.map((c) => `${c.file}:${c.line}`)).toEqual([
      'src/b.ts:2',
      'src/b.ts:11',
      'src/c.ts:1',
    ]);
  });

  it('partial index → data tagged index_partial, also without symbols', async () => {
    const { service } = makeService({
      state: state({ status: 'partial' }),
      symbols: [sym('src/a.ts', 'A')],
      callers: [ref('src/b.ts', 'A')],
    });
    const withData = await service.getBlastRadius('r1', ['src/a.ts']);
    expect(withData.callers).toHaveLength(1);
    expect(withData).toMatchObject({ degraded: true, reason: 'index_partial', indexedSha: 'sha-1' });

    const noSymbols = await service.getBlastRadius('r1', ['README.md']);
    expect(noSymbols.changedSymbols).toEqual([]);
    expect(noSymbols).toMatchObject({ degraded: true, reason: 'index_partial', indexedSha: 'sha-1' });
  });

  it('an empty stored SHA becomes undefined', async () => {
    const { service } = makeService({
      state: state({ lastIndexedSha: '' }),
      symbols: [sym('src/a.ts', 'A')],
    });
    expect((await service.getBlastRadius('r1', ['src/a.ts'])).indexedSha).toBeUndefined();
  });
});

describe('getBlastRadius — no usable index', () => {
  const cases = [
    { name: 'flag off', flag: false, state: state(), reason: 'flag_off' },
    { name: 'no row', flag: true, state: null, reason: 'no_data' },
    {
      name: 'failed row',
      flag: true,
      state: state({ status: 'failed', degraded: true, degradedReason: 'index_failed' }),
      reason: 'index_failed',
    },
  ] as const;

  it.each(cases)('$name + indexOnly → empty $reason, clone untouched', async (c) => {
    const { service, repo, codeIndex } = makeService({ flag: c.flag, state: c.state });
    const result = await service.getBlastRadius('r1', ['src/a.ts'], { indexOnly: true });
    expect(result).toEqual({
      changedSymbols: [],
      callers: [],
      impactedEndpoints: [],
      degraded: true,
      reason: c.reason,
    });
    expect(codeIndex.symbols).not.toHaveBeenCalled();
    expect(codeIndex.references).not.toHaveBeenCalled();
    expect(repo.getRepoBasics).not.toHaveBeenCalled();
  });

  it.each(cases)('$name without indexOnly → clone search with reason $reason', async (c) => {
    const { service, codeIndex } = makeService({ flag: c.flag, state: c.state });
    const result = await service.getBlastRadius('r1', ['src/a.ts']);
    expect(codeIndex.symbols).toHaveBeenCalled();
    expect(result.callers).toEqual([
      { file: 'src/b.ts', symbol: 'b.ts', viaSymbol: 'A', line: 7, rank: 0 },
    ]);
    expect(result).toMatchObject({ degraded: true, reason: c.reason });
  });
});
