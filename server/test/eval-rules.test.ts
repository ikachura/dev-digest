import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import type { EvalCaseInput, EvalExpectation } from '@devdigest/shared';
import { EVAL_LIMITS, checkEvalCase } from '../src/vendor/shared/eval-rules.js';
import { newSideLines, parseUnifiedDiff } from '../src/vendor/shared/diff-parser.js';
import { buildLineIndex } from '../../reviewer-core/src/grounding.js';
import { SEED_FINDINGS, SEED_PR_FILES } from '../src/db/seed-demo-pr.js';

const header = (path: string) => `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n`;

// New side: lines 10, 11, 12 and 40, 41.
const DIFF = `${header('src/a.ts')}@@ -10,2 +10,3 @@
 const a = 1;
+const b = 2;
 const c = 3;
@@ -39,1 +40,2 @@
 const d = 4;
+const e = 5;`;

const row = (
  start_line: number,
  end_line: number,
  type: EvalExpectation['type'] = 'must_find',
  file = 'src/a.ts',
): EvalExpectation => ({ type, file, start_line, end_line });

const input = (patch: Partial<EvalCaseInput> = {}): EvalCaseInput => ({
  name: 'A case',
  input_diff: DIFF,
  input_meta: { title: null, description: null },
  expected_output: [],
  ...patch,
});
const check = (patch: Partial<EvalCaseInput>) => {
  const value = input(patch);
  return checkEvalCase(value, newSideLines(value.input_diff));
};

/** A readable diff of exactly this many UTF-8 bytes, most of them in 2-byte characters. */
function diffOfBytes(bytes: number): string {
  const start = `${header('src/a.ts')}@@ -0,0 +1,1 @@\n+`;
  const rest = bytes - start.length;
  return start + 'є'.repeat(Math.floor(rest / 2)) + 'x'.repeat(rest % 2);
}

describe('checkEvalCase', () => {
  it('accepts a correct case and an empty list of expectations', () => {
    // one right row per type
    expect(check({ expected_output: [row(11, 11), row(40, 41, 'must_not_flag')] })).toEqual([]);
    // "any finding is wrong" is a valid case
    expect(check({ expected_output: [] })).toEqual([]);
  });

  it('refuses an empty name', () => {
    // spaces are not a name
    expect(check({ name: '  ' })).toEqual([{ code: 'name_empty' }]);
    // one character is
    expect(check({ name: 'x' })).toEqual([]);
  });

  it('limits the diff to 65,536 bytes of UTF-8', () => {
    const atLimit = diffOfBytes(65_536);
    // the helper made what it promises: fewer characters than bytes
    expect([Buffer.byteLength(atLimit), atLimit.length < 40_000]).toEqual([65_536, true]);
    // exactly 64 KB is allowed
    expect(check({ input_diff: atLimit })).toEqual([]);
    // one byte more is not
    expect(check({ input_diff: diffOfBytes(65_537) })).toEqual([{ code: 'diff_too_large' }]);
  });

  it('does not parse a diff that has more characters than the limit has bytes', () => {
    const start = `${header('src/a.ts')}@@ -0,0 +1,1 @@\n+`;
    const ofLength = (n: number) => start + 'x'.repeat(n - start.length);
    // the limit of the parser is the limit of the rules
    expect(newSideLines(ofLength(EVAL_LIMITS.diff_bytes)).files.size).toBe(1);
    // one character more is not read at all
    expect(newSideLines(ofLength(EVAL_LIMITS.diff_bytes + 1)).files.size).toBe(0);
    // the only reason shown is the size, not the lines that were never read
    expect(check({ input_diff: ofLength(65_537), expected_output: [row(1, 1)] })).toEqual([
      { code: 'diff_too_large' },
    ]);
  });

  it.each([
    ['name', { name: 'a\0b' }],
    ['diff', { input_diff: `${DIFF}\n+a\0b` }],
    ['PR title', { input_meta: { title: 'a\ud83d', description: null } }],
    ['PR description', { input_meta: { title: null, description: '\ude00a' } }],
    ['notes', { notes: 'a\0' }],
    ['label', { expected_output: [{ ...row(11, 11), title: 'a\ud83d' }] }],
  ] satisfies [string, Partial<EvalCaseInput>][])(
    'refuses NUL and a cut emoji in the %s',
    (_where, patch) => {
      // Postgres could not store it
      expect(check(patch)).toEqual([{ code: 'forbidden_characters' }]);
    },
  );

  it('allows whole emoji and control characters that Postgres stores', () => {
    // a surrogate pair, a tab and a line feed
    expect(check({ name: 'a 🔒', notes: 'a\tb\nc' })).toEqual([]);
  });

  it('refuses a diff without a file with a hunk', () => {
    // nothing at all
    expect(check({ input_diff: '' })).toEqual([{ code: 'diff_without_hunks' }]);
    // text that is no diff
    expect(check({ input_diff: 'hello\nworld' })).toEqual([{ code: 'diff_without_hunks' }]);
    // a file without a hunk
    expect(check({ input_diff: header('src/a.ts') })).toEqual([{ code: 'diff_without_hunks' }]);
  });

  it('refuses a hunk that declares lines but has none, at once', () => {
    const empty = '@@ -1 +1,999999999 @@';
    // alone in its file
    expect(check({ input_diff: header('src/b.ts') + empty })).toEqual([{ code: 'diff_unreadable' }]);
    // with a final line break
    expect(check({ input_diff: `${header('src/b.ts')}${empty}\n` })).toEqual([
      { code: 'diff_unreadable' },
    ]);
    // without a file header
    expect(check({ input_diff: empty })).not.toEqual([]);
    // after a good hunk of the same file
    expect(check({ input_diff: `${DIFF}\n${empty}` })).toEqual([{ code: 'diff_unreadable' }]);
    // before a good file
    expect(check({ input_diff: `${header('src/b.ts')}${empty}\n${DIFF}` })).toEqual([
      { code: 'diff_unreadable' },
    ]);
    // one declared line is enough
    expect(check({ input_diff: `${DIFF}\n@@ -50 +51 @@\n-gone` })).toEqual([
      { code: 'diff_unreadable' },
    ]);
  }, 2_000);

  it('refuses a hunk header with a number above 2^31 - 1', () => {
    const at = (numbers: string) => check({ input_diff: `${header('src/a.ts')}@@ ${numbers} @@\n+x` });
    // the largest number a Postgres integer holds
    expect(at('-1,0 +2147483647,1')).toEqual([]);
    // one more, in each of the four places
    expect(
      ['-2147483648,0 +1,1', '-1,2147483648 +1,1', '-1,0 +2147483648,1', '-1,0 +1,2147483648'].map(at),
    ).toEqual(Array(4).fill([{ code: 'diff_unreadable' }]));
  });

  it('allows 20 expectations and refuses 21', () => {
    const rows = (n: number) => Array.from({ length: n }, () => row(11, 11));
    // at the limit
    expect(check({ expected_output: rows(20) })).toEqual([]);
    // above it; the rows are not checked one by one
    expect(check({ expected_output: rows(21) })).toEqual([{ code: 'too_many_expectations' }]);
  });

  it('refuses reversed lines and names the row', () => {
    // the same line twice is not reversed
    expect(check({ expected_output: [row(11, 11)] })).toEqual([]);
    // no second problem for the same row
    expect(check({ expected_output: [row(11, 11), row(12, 11)] })).toEqual([
      { code: 'lines_reversed', index: 1 },
    ]);
  });

  it('refuses a row that shares no line with the new side of its file', () => {
    // one shared line is enough, at both ends of the hunk
    expect(check({ expected_output: [row(1, 10), row(12, 39)] })).toEqual([]);
    // the line before, the lines between the hunks and the line after
    expect(check({ expected_output: [row(9, 9), row(13, 39), row(42, 50)] })).toEqual([
      { code: 'outside_diff', index: 0 },
      { code: 'outside_diff', index: 1 },
      { code: 'outside_diff', index: 2 },
    ]);
    // the right lines of a file that is not in the diff
    expect(check({ expected_output: [row(11, 11, 'must_find', 'a.ts')] })).toEqual([
      { code: 'outside_diff', index: 0 },
    ]);
  });

  it('refuses the seed finding whose lines are outside the demo diff', () => {
    const file = SEED_PR_FILES.find((f) => f.path === 'src/api/public/webhooks.ts')!;
    const seeded = SEED_FINDINGS.find((f) => f.file === file.path && f.startLine === 88)!;
    const input_diff = header(file.path) + file.patch;
    // the finding is still the one the spec names
    expect([seeded.startLine, seeded.endLine]).toEqual([88, 91]);
    // its lines are not in the hunk
    expect(
      check({ input_diff, expected_output: [row(88, 91, 'must_not_flag', file.path)] }),
    ).toEqual([{ code: 'outside_diff', index: 0 }]);
    // the hunk covers lines 20 to 37
    expect(check({ input_diff, expected_output: [row(37, 37, 'must_find', file.path)] })).toEqual([]);
  });

  it('checks a range of two billion lines at once', () => {
    // the range covers the hunks
    expect(check({ expected_output: [row(1, 2_000_000_000)] })).toEqual([]);
    // the range starts after them
    expect(check({ expected_output: [row(42, 2_000_000_000)] })).toEqual([
      { code: 'outside_diff', index: 0 },
    ]);
  }, 2_000);

  it('refuses a must_find and a must_not_flag that share a line', () => {
    // one shared line; both rows are named
    expect(check({ expected_output: [row(10, 11), row(11, 12, 'must_not_flag')] })).toEqual([
      { code: 'contradiction', index: 0 },
      { code: 'contradiction', index: 1 },
    ]);
    // neighbouring lines do not contradict
    expect(check({ expected_output: [row(10, 10), row(11, 12, 'must_not_flag')] })).toEqual([]);
    // two rows of one type may overlap
    expect(check({ expected_output: [row(10, 11), row(11, 12)] })).toEqual([]);
  });

  it('two files with the same lines do not contradict', () => {
    const input_diff = `${DIFF}\n${header('src/b.ts')}@@ -0,0 +11,1 @@\n+x`;
    // the path is part of the place
    expect(
      check({ input_diff, expected_output: [row(11, 11), row(11, 11, 'must_not_flag', 'src/b.ts')] }),
    ).toEqual([]);
  });

  it('lists all problems together', () => {
    // the user sees everything in one go
    expect(check({ name: '', input_diff: '', expected_output: [row(2, 1)] })).toEqual([
      { code: 'name_empty' },
      { code: 'diff_without_hunks' },
      { code: 'lines_reversed', index: 0 },
    ]);
  });
});

describe('newSideLines', () => {
  const a = header('src/a.ts');
  it.each([
    ['a final line break', `${a}@@ -10,2 +10,2 @@\n x\n+y\n`, { 'src/a.ts': [10, 11] }],
    ['several empty lines at the end', `${a}@@ -10,2 +10,2 @@\r\n x\r\n+y\r\n\r\n\n`, { 'src/a.ts': [10, 11] }],
    [
      'a "\\ No newline" marker at the end',
      `${a}@@ -1,1 +1,2 @@\n x\n+y\n\\ No newline at end of file\n`,
      { 'src/a.ts': [1, 2] },
    ],
    [
      'a "\\ No newline" marker inside the hunk',
      `${a}@@ -5,1 +5,2 @@\n-x\n\\ No newline at end of file\n+y\n+z`,
      { 'src/a.ts': [5, 6] },
    ],
    [
      'two files with an empty line between them',
      `${a}@@ -3,1 +3,1 @@\n-x\n+y\n\n${header('src/b.ts')}@@ -7,0 +8,1 @@\n+z\n`,
      { 'src/a.ts': [3], 'src/b.ts': [8] },
    ],
    ['a hunk that only deletes lines', `${a}@@ -20,2 +19,0 @@\n-x\n-y\n`, { 'src/a.ts': [19] }],
    ['an empty context line inside a hunk', `${a}@@ -1,3 +1,3 @@\n x\n\n+y`, { 'src/a.ts': [1, 2, 3] }],
  ])('%s', (_name, raw, expected) => {
    const result = newSideLines(raw);
    // the numbers written above, counted by hand
    expect(Object.fromEntries([...result.files].map(([p, lines]) => [p, [...lines]]))).toEqual(expected);
    // such diffs come from git and GitHub
    expect(result.unreadable).toBe(false);

    const gate = buildLineIndex(parseUnifiedDiff(raw));
    const missing = [...result.files].flatMap(([p, lines]) => [...lines].filter((n) => !gate.get(p)?.has(n)));
    // the grounding gate keeps a finding on each of these lines
    expect(missing).toEqual([]);
  });

  const plain = (path: string, lines: string) => `--- ${path}\n+++ ${path}\n@@ -1,1 +1,2 @@\n x\n${lines}\n`;

  it('reads a plain diff of one file', () => {
    const result = newSideLines(plain('src/a.ts', '+y'));
    // `diff -u` writes no "diff --git" line
    expect([...result.files]).toEqual([['src/a.ts', new Set([1, 2])]]);
    // and there is nothing ambiguous in it
    expect(result.unreadable).toBe(false);
  });

  it.each([
    ['a plain diff of several files', plain('src/a.ts', '+y') + plain('src/b.ts', '+z')],
    ['an added line that begins with "++ "', `${a}@@ -1,1 +1,2 @@\n x\n+++ y\n`],
    [
      'such a line in the first of two files',
      `${a}@@ -1,1 +1,2 @@\n x\n+++ y\n${header('src/b.ts')}@@ -1,1 +1,1 @@\n z\n`,
    ],
  ])('refuses %s', (_name, raw) => {
    // the parser of the engine takes the line for a new file name
    expect(newSideLines(raw).unreadable).toBe(true);
    // the form and the API name the diff, not the lines of an expectation
    expect(check({ input_diff: raw })).toEqual([{ code: 'diff_unreadable' }]);
  });

  it('a deleted file has no new side', () => {
    const raw = 'diff --git a/x.ts b/x.ts\n--- a/x.ts\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-x\n';
    // no path to point to, and nothing wrong with the diff
    expect(newSideLines(raw)).toEqual({ files: new Map(), unreadable: false });
  });
});

describe('files that the client loads at run time (D12)', () => {
  it.each(['eval-rules.ts', 'diff-parser.ts'])('%s imports nothing at run time', (file) => {
    const source = readFileSync(new URL(`../src/vendor/shared/${file}`, import.meta.url), 'utf8');
    const js = ts.transpile(source, {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      verbatimModuleSyntax: true,
      removeComments: true,
    });
    // Next cannot resolve a neighbour written as ./x.js
    expect(js).not.toMatch(/\bimport\b|\brequire\b|\bfrom\s*['"]/);
  });
});
