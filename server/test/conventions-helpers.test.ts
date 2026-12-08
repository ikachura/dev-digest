import { describe, it, expect } from 'vitest';
import {
  buildExtractionUserMessage,
  groundCandidates,
  locateSnippet,
  normalizeRule,
  sortConventions,
  truncateForPrompt,
} from '../src/modules/conventions/helpers.js';
import { MAX_FILE_LINES } from '../src/modules/conventions/constants.js';
import type { ConventionCandidate } from '@devdigest/shared';

const FILE = [
  "import { db } from './db';",
  '',
  'export async function loadUser(id: string) {',
  '  const user = await db.users.find(id);',
  '',
  '  const posts = await db.posts.findMany({ userId: id });',
  '  return { user, posts };',
  '}',
].join('\n');

describe('locateSnippet', () => {
  it('finds a verbatim snippet and returns 1-based lines', () => {
    expect(locateSnippet(FILE, '  const user = await db.users.find(id);')).toEqual({
      startLine: 4,
      endLine: 4,
    });
  });

  it('ignores indentation, inner spacing and blank lines', () => {
    const snippet = 'const user   = await db.users.find(id);\nconst posts = await db.posts.findMany({ userId: id });';
    expect(locateSnippet(FILE, snippet)).toEqual({ startLine: 4, endLine: 6 });
  });

  it('rejects a snippet that is not in the file (edited or invented)', () => {
    expect(locateSnippet(FILE, 'const user = await db.users.findOne(id);')).toBeNull();
    expect(locateSnippet(FILE, 'const user = await db.users.find(id);\n// ...\nreturn { user };')).toBeNull();
  });

  it('rejects trivially short snippets', () => {
    expect(locateSnippet(FILE, '}')).toBeNull();
    expect(locateSnippet(FILE, '   \n  ')).toBeNull();
  });
});

describe('groundCandidates', () => {
  const files = [{ path: 'src/users.ts', content: FILE }];
  const cand = (over: Partial<{ rule: string; evidence_path: string; evidence_snippet: string; confidence: number }>) => ({
    rule: 'Use async/await instead of .then() chains',
    evidence_path: 'src/users.ts',
    evidence_snippet: 'const user = await db.users.find(id);',
    confidence: 0.9,
    ...over,
  });

  it('keeps grounded candidates with the real file lines', () => {
    const { kept, dropped } = groundCandidates([cand({ evidence_path: './src/users.ts' })], files);
    expect(dropped).toBe(0);
    expect(kept[0]).toMatchObject({
      evidencePath: 'src/users.ts',
      evidenceSnippet: '  const user = await db.users.find(id);',
      startLine: 4,
      endLine: 4,
    });
  });

  it('drops a file that was not sampled and a snippet not in the file', () => {
    const { kept, dropped } = groundCandidates(
      [
        cand({ evidence_path: 'src/other.ts' }),
        cand({ rule: 'Other rule', evidence_snippet: 'throw new Error("nope");' }),
      ],
      files,
    );
    expect(kept).toHaveLength(0);
    expect(dropped).toBe(2);
  });

  it('drops duplicates within the batch and against decided rules', () => {
    const { kept, dropped } = groundCandidates(
      [cand({}), cand({ rule: 'use async/await instead of .then() chains!' }), cand({ rule: 'Name files in kebab-case' })],
      files,
      [{ rule: 'Name files in kebab-case.', evidencePath: null, startLine: null, endLine: null }],
    );
    expect(kept.map((k) => k.rule)).toEqual(['Use async/await instead of .then() chains']);
    expect(dropped).toBe(2);
  });

  it('drops a candidate on the same evidence as an edited decided rule', () => {
    const { kept } = groundCandidates([cand({})], files, [
      { rule: 'Prefer await (edited by the user)', evidencePath: 'src/users.ts', startLine: 3, endLine: 5 },
    ]);
    expect(kept).toHaveLength(0);
    const other = groundCandidates([cand({})], files, [
      { rule: 'x', evidencePath: 'src/users.ts', startLine: 6, endLine: 7 },
    ]);
    expect(other.kept).toHaveLength(1);
  });
});

describe('prompt input', () => {
  it('wraps every file in an untrusted <file> block', () => {
    const msg = buildExtractionUserMessage('acme/api', [{ path: 'a.ts', content: 'x' }]);
    expect(msg).toContain('<file path="a.ts">\nx\n</file>');
    expect(msg).toContain('acme/api');
  });

  it('truncates long files', () => {
    const long = Array.from({ length: MAX_FILE_LINES + 50 }, (_, i) => `line ${i}`).join('\n');
    const out = truncateForPrompt(long);
    expect(out.split('\n')).toHaveLength(MAX_FILE_LINES + 1);
    expect(out.endsWith('[… truncated]')).toBe(true);
  });

  it('normalizes rules for dedupe', () => {
    expect(normalizeRule('  Use Result<T, E>!  ')).toBe('use result t e');
  });
});

describe('sortConventions', () => {
  const c = (id: string, status: ConventionCandidate['status'], confidence: number): ConventionCandidate => ({
    id, rule: id, evidence_path: 'a', evidence_snippet: 'b', confidence, accepted: status === 'accepted', status,
  });
  it('orders accepted → pending → rejected, then by confidence', () => {
    const out = sortConventions([c('r', 'rejected', 0.9), c('p1', 'pending', 0.5), c('a', 'accepted', 0.1), c('p2', 'pending', 0.8)]);
    expect(out.map((x) => x.id)).toEqual(['a', 'p2', 'p1', 'r']);
  });
});
