import { describe, expect, it } from 'vitest';
import { BlastRadius } from '@devdigest/shared';
import { buildBlastRadius, isTestFile } from '../src/modules/blast/blast.domain.js';
import type { BlastCallerRow, BlastResult } from '../src/modules/repo-intel/types.js';

const decl = (name: string, file = 'src/a.ts', kind = 'function') => ({ name, file, kind });
const call = (viaSymbol: string, file: string, line = 1, rank = 0): BlastCallerRow => ({
  file,
  symbol: `in ${file}`,
  viaSymbol,
  line,
  rank,
});

/** Facade result; `symbolStats` is derived from the callers unless given. */
function result(over: Partial<BlastResult>): BlastResult {
  const callers = over.callers ?? [];
  const names = [...new Set(callers.map((c) => c.viaSymbol))];
  return {
    changedSymbols: [],
    impactedEndpoints: [],
    factsByFile: {},
    symbolStats: names.map((viaSymbol) => {
      const own = callers.filter((c) => c.viaSymbol === viaSymbol);
      return { viaSymbol, callersTotal: own.length, callerFiles: [...new Set(own.map((c) => c.file))] };
    }),
    indexedSha: 'sha-1',
    degraded: false,
    ...over,
    callers,
  };
}

describe('buildBlastRadius', () => {
  it('builds the documented response (spec example)', () => {
    const blast = buildBlastRadius(
      4,
      result({
        changedSymbols: [
          decl('rateLimit', 'src/middleware/ratelimit.ts'),
          decl('buildKey', 'src/middleware/ratelimit.ts'),
          decl('RateLimitOptions', 'src/middleware/ratelimit.ts', 'interface'),
        ],
        callers: [
          call('buildKey', 'src/jobs/cleanup.ts', 31, 0.1),
          call('rateLimit', 'src/middleware/ratelimit.test.ts', 9, 0),
          call('rateLimit', 'src/api/users.ts', 14, 0.2),
          call('rateLimit', 'src/api/public/index.ts', 23, 0.3),
        ],
        factsByFile: {
          'src/jobs/cleanup.ts': { endpoints: [], crons: ['0 3 * * *'] },
          'src/api/users.ts': { endpoints: ['GET /users'], crons: [] },
          'src/api/public/index.ts': { endpoints: ['GET /public/status'], crons: [] },
        },
      }),
    );
    expect(BlastRadius.parse(blast)).toEqual(blast);
    expect(blast.downstream).toEqual([
      {
        symbol: 'rateLimit',
        callers: [
          { name: 'in src/api/public/index.ts', file: 'src/api/public/index.ts', line: 23 },
          { name: 'in src/api/users.ts', file: 'src/api/users.ts', line: 14 },
          {
            name: 'in src/middleware/ratelimit.test.ts',
            file: 'src/middleware/ratelimit.test.ts',
            line: 9,
          },
        ],
        callers_total: 3,
        endpoints_affected: ['GET /public/status', 'GET /users'],
        crons_affected: [],
      },
      {
        symbol: 'buildKey',
        callers: [{ name: 'in src/jobs/cleanup.ts', file: 'src/jobs/cleanup.ts', line: 31 }],
        callers_total: 1,
        endpoints_affected: [],
        crons_affected: ['0 3 * * *'],
      },
    ]);
    expect(blast.changed_symbols).toHaveLength(3);
    expect(blast.summary).toBe('3 symbols changed, 4 callers, 2 endpoints, 1 cron.');
    expect(blast.totals).toEqual({ symbols: 3, callers: 4, endpoints: 2, crons: 1 });
    expect(blast.file_facts!.map((f) => f.file)).toEqual([
      'src/api/public/index.ts',
      'src/api/users.ts',
      'src/jobs/cleanup.ts',
    ]);
    expect(blast).toMatchObject({
      changed_files: 4,
      degraded: false,
      reason: null,
      indexed_sha: 'sha-1',
    });
  });

  it('drops the only declaring file as its own caller, from rows, totals and facts', () => {
    const blast = buildBlastRadius(
      1,
      result({
        changedSymbols: [decl('A'), decl('B')],
        callers: [call('A', 'src/a.ts'), call('A', 'src/b.ts'), call('B', 'src/a.ts')],
        factsByFile: { 'src/a.ts': { endpoints: ['GET /self'], crons: [] } },
      }),
    );
    expect(blast.downstream).toHaveLength(1); // B is called only by itself
    expect(blast.downstream[0]).toMatchObject({ symbol: 'A', callers_total: 1, endpoints_affected: [] });
    expect(blast.downstream[0]!.callers.map((c) => c.file)).toEqual(['src/b.ts']);
    expect(blast.totals).toEqual({ symbols: 2, callers: 1, endpoints: 0, crons: 0 });
    expect(blast.file_facts).toEqual([]);
  });

  it('merges the same name declared in two files and keeps their mutual calls', () => {
    const blast = buildBlastRadius(
      2,
      result({
        changedSymbols: [decl('A', 'src/a.ts'), decl('A', 'src/b.ts')],
        callers: [call('A', 'src/b.ts'), call('A', 'src/c.ts')],
      }),
    );
    expect(blast.downstream).toHaveLength(1);
    expect(blast.downstream[0]!.callers.map((c) => c.file)).toEqual(['src/b.ts', 'src/c.ts']);
    expect(blast.changed_symbols.map((s) => s.file)).toEqual(['src/a.ts', 'src/b.ts']);
  });

  it('puts test callers last even with a higher rank', () => {
    const blast = buildBlastRadius(
      1,
      result({
        changedSymbols: [decl('A')],
        callers: [call('A', 'test/a.test.ts', 1, 9), call('A', 'src/c.ts', 1, 1), call('A', 'src/b.ts', 1, 1)],
      }),
    );
    expect(blast.downstream[0]!.callers.map((c) => c.file)).toEqual([
      'src/b.ts',
      'src/c.ts',
      'test/a.test.ts',
    ]);
  });

  it('drops noise facts: test files, template paths, non-path endpoints', () => {
    const blast = buildBlastRadius(
      1,
      result({
        changedSymbols: [decl('A')],
        callers: [call('A', 'src/routes.ts'), call('A', 'src/client.ts'), call('A', 'src/x.spec.ts')],
        factsByFile: {
          'src/routes.ts': { endpoints: ['POST /b', 'GET /a', 'GET /${id}'], crons: ['job:poll'] },
          'src/client.ts': { endpoints: ['GET https://example.com/x', 'GET agents'], crons: [] },
          'src/x.spec.ts': { endpoints: ['GET /fixture'], crons: ['* * * * *'] },
        },
      }),
    );
    expect(blast.downstream[0]!.endpoints_affected).toEqual(['GET /a', 'POST /b']);
    expect(blast.downstream[0]!.crons_affected).toEqual(['job:poll']);
    expect(blast.file_facts).toEqual([
      { file: 'src/routes.ts', endpoints: ['GET /a', 'POST /b'], crons: ['job:poll'] },
    ]);
  });

  it('counts callers and facts of capped callers; endpoints are distinct across symbols', () => {
    const blast = buildBlastRadius(
      1,
      result({
        changedSymbols: [decl('A'), decl('B')],
        callers: [call('A', 'src/b.ts', 1, 2), call('B', 'src/hidden.ts', 1, 1)],
        symbolStats: [
          { viaSymbol: 'A', callersTotal: 25, callerFiles: ['src/b.ts', 'src/hidden.ts'] },
          { viaSymbol: 'B', callersTotal: 1, callerFiles: ['src/hidden.ts'] },
        ],
        factsByFile: { 'src/hidden.ts': { endpoints: ['GET /hidden'], crons: [] } },
      }),
    );
    expect(blast.downstream[0]).toMatchObject({
      symbol: 'A',
      callers_total: 25,
      endpoints_affected: ['GET /hidden'],
    });
    expect(blast.totals).toEqual({ symbols: 2, callers: 26, endpoints: 1, crons: 0 });
  });

  it('orders symbols by max rank, endpoint count, total callers, name', () => {
    const blast = buildBlastRadius(
      1,
      result({
        changedSymbols: ['z', 'y', 'c', 'b', 'top'].map((n) => decl(n)),
        callers: [
          call('z', 'src/1.ts'),
          call('y', 'src/2.ts'),
          call('y', 'src/3.ts'),
          call('c', 'src/1.ts'),
          call('b', 'src/api.ts'),
          call('top', 'src/4.ts', 1, 5),
        ],
        factsByFile: { 'src/api.ts': { endpoints: ['GET /x'], crons: [] } },
      }),
    );
    expect(blast.downstream.map((d) => d.symbol)).toEqual(['top', 'b', 'y', 'c', 'z']);
  });

  it('groups symbols named like Object.prototype members', () => {
    const blast = buildBlastRadius(
      1,
      result({
        changedSymbols: [decl('constructor'), decl('__proto__')],
        callers: [call('constructor', 'src/b.ts'), call('__proto__', 'src/b.ts')],
      }),
    );
    expect(blast.downstream.map((d) => d.symbol)).toEqual(['__proto__', 'constructor']);
  });

  it('no callers → zero totals (known), not null; singular summary', () => {
    const blast = buildBlastRadius(1, result({ changedSymbols: [decl('A')] }));
    expect(blast.downstream).toEqual([]);
    expect(blast.totals).toEqual({ symbols: 1, callers: 0, endpoints: 0, crons: 0 });
    expect(blast.summary).toBe('1 symbol changed, 0 callers, 0 endpoints, 0 crons.');
  });

  it('partial index → data plus degraded, reason and a note in the summary', () => {
    const blast = buildBlastRadius(
      1,
      result({
        changedSymbols: [decl('A')],
        callers: [call('A', 'src/b.ts')],
        degraded: true,
        reason: 'index_partial',
      }),
    );
    expect(blast).toMatchObject({ degraded: true, reason: 'index_partial', indexed_sha: 'sha-1' });
    expect(blast.downstream).toHaveLength(1);
    expect(blast.summary).toBe(
      '1 symbol changed, 1 caller, 0 endpoints, 0 crons. The index is incomplete, so callers may be missing.',
    );
  });

  it('no index → unknown impact: totals null, reason kept', () => {
    const blast = buildBlastRadius(3, {
      changedSymbols: [],
      callers: [],
      impactedEndpoints: [],
      degraded: true,
      reason: 'index_failed',
    });
    expect(blast).toEqual({
      changed_symbols: [],
      downstream: [],
      summary: 'Impact is unknown: the repository index is not available.',
      changed_files: 3,
      totals: null,
      file_facts: [],
      degraded: true,
      reason: 'index_failed',
      indexed_sha: null,
    });
  });

  it('no changed files → its own state, not degraded', () => {
    expect(buildBlastRadius(0, result({}))).toEqual({
      changed_symbols: [],
      downstream: [],
      summary: 'No changed files are stored for this pull request.',
      changed_files: 0,
      totals: null,
      file_facts: [],
      degraded: false,
      reason: null,
      indexed_sha: null,
    });
  });
});

describe('isTestFile', () => {
  it.each([
    ['server/test/a.ts', true],
    ['tests/a.ts', true],
    ['src/__tests__/a.ts', true],
    ['e2e/run.mjs', true],
    ['packages/web/e2e/x.ts', true],
    ['src/a.test.tsx', true],
    ['src/a.spec.js', true],
    ['src/latest.ts', false],
    ['src/testing/a.ts', false],
  ])('%s → %s', (path, expected) => {
    expect(isTestFile(path)).toBe(expected);
  });
});
