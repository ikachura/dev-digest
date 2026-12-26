import { describe, it, expect } from 'vitest';
import { canSliceByFile, headerPath, isOwnFile, parseUnifiedDiff, stripIgnoredFiles } from './diff.js';

/**
 * Sanity test for the self-authored unified-diff parser (agent-runner cannot
 * import the server's `git/diff-parser.ts` — outside owned paths and would
 * break the ncc bundle's self-containment). Must produce the exact
 * `UnifiedDiff`/`DiffHunk` shape the citation-grounding gate needs: per-file
 * hunks with the set of new-side line numbers they cover.
 */
export const FIXTURE_DIFF_RAW = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -9,3 +9,4 @@
 host: 'localhost',
+apiKey: 'sk_live_abcdef123456',
 port: 3000,
 timeout: 30,
`;

describe('parseUnifiedDiff', () => {
  it('parses a single-file, single-hunk diff into files + hunks + new-side line numbers', () => {
    const diff = parseUnifiedDiff(FIXTURE_DIFF_RAW);

    expect(diff.raw).toBe(FIXTURE_DIFF_RAW);
    expect(diff.files).toHaveLength(1);
    const file = diff.files[0]!;
    expect(file.path).toBe('src/config.ts');
    expect(file.additions).toBe(1);
    expect(file.deletions).toBe(0);
    expect(file.hunks).toHaveLength(1);

    const hunk = file.hunks[0]!;
    expect(hunk.oldStart).toBe(9);
    expect(hunk.oldLines).toBe(3);
    expect(hunk.newStart).toBe(9);
    expect(hunk.newLines).toBe(4);
    // context(9), added(10), context(11), context(12)
    expect(hunk.newLineNumbers).toEqual([9, 10, 11, 12]);
  });

  it('a line NOT covered by any hunk (e.g. 999) is absent from new-side line numbers', () => {
    const diff = parseUnifiedDiff(FIXTURE_DIFF_RAW);
    const covered = new Set(diff.files[0]!.hunks.flatMap((h) => h.newLineNumbers));
    expect(covered.has(999)).toBe(false);
  });

  it('handles multiple files', () => {
    const raw = `diff --git a/a.ts b/a.ts
--- a/a.ts
+++ b/a.ts
@@ -1,1 +1,2 @@
 line one
+line two
diff --git a/b.ts b/b.ts
--- a/b.ts
+++ b/b.ts
@@ -5,2 +5,2 @@
-old line
+new line
 unchanged
`;
    const diff = parseUnifiedDiff(raw);
    expect(diff.files.map((f) => f.path)).toEqual(['a.ts', 'b.ts']);
    expect(diff.files[1]!.deletions).toBe(1);
    expect(diff.files[1]!.additions).toBe(1);
  });
});

describe('parseUnifiedDiff — lines that look like headers', () => {
  it('counts changed lines that start with -- or ++, and keeps the file path', () => {
    const diff = parseUnifiedDiff(`diff --git a/q.sql b/q.sql
--- a/q.sql
+++ b/q.sql
@@ -1,2 +1,2 @@
--- old comment
+++ counter
 select 1;
`);
    const file = diff.files[0]!;
    expect(file.path).toBe('q.sql');
    expect([file.additions, file.deletions]).toEqual([1, 1]);
    expect(file.hunks[0]!.newLineNumbers).toEqual([1, 2]);
  });

  it('does not count the "No newline at end of file" marker as a line', () => {
    const diff = parseUnifiedDiff(`diff --git a/a.ts b/a.ts
--- a/a.ts
+++ b/a.ts
@@ -1 +1 @@
-old
\\ No newline at end of file
+new
\\ No newline at end of file
`);
    expect(diff.files[0]!.hunks[0]!.newLineNumbers).toEqual([1]);
  });
});

describe('headerPath', () => {
  it.each([
    ['b/src/a.ts', 'src/a.ts'],
    [String.raw`"b/src/\303\251.ts"`, 'src/é.ts'],
    ['b/my file.ts\t', 'my file.ts'],
    ['b/.github/workflows/devdigest-review.yml ', '.github/workflows/devdigest-review.yml '],
    [String.raw`"b/a \"q\" \\ \t.ts"`, 'a "q" \\ \t.ts'],
  ])('reads %s', (printed, path) => expect(headerPath(printed)).toBe(path));
});

describe('isOwnFile', () => {
  it.each([
    ['.devdigest/runner/index.mjs', true],
    ['.github/workflows/devdigest-review.yml', true],
    ['.github/workflows/devdigest-review.yml.yml', false],
    ['.devdigest-other/x', false],
    ['.devdigest', false],
    ['src/.devdigest/x', false],
  ])('%s: %s', (file, own) => expect(isOwnFile(file)).toBe(own));
});

describe('stripIgnoredFiles', () => {
  const raw = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -1,1 +1,2 @@
 keep me
+real change
diff --git a/.devdigest/runner/index.js b/.devdigest/runner/index.js
--- a/.devdigest/runner/index.js
+++ b/.devdigest/runner/index.js
@@ -1,1 +1,1 @@
-old bundle
+new bundle
diff --git a/.github/workflows/devdigest-review.yml b/.github/workflows/devdigest-review.yml
--- a/.github/workflows/devdigest-review.yml
+++ b/.github/workflows/devdigest-review.yml
@@ -1,1 +1,2 @@
 name: DevDigest Review
+on: pull_request
`;

  it('drops the .devdigest/ runner bundle (the source of the GitHub 422)', () => {
    const files = parseUnifiedDiff(stripIgnoredFiles(raw)).files.map((f) => f.path);
    expect(files).not.toContain('.devdigest/runner/index.js');
  });

  it('drops the generated .github/workflows/ file', () => {
    const files = parseUnifiedDiff(stripIgnoredFiles(raw)).files.map((f) => f.path);
    expect(files).not.toContain('.github/workflows/devdigest-review.yml');
  });

  it('keeps the target repo files untouched', () => {
    const diff = parseUnifiedDiff(stripIgnoredFiles(raw));
    expect(diff.files.map((f) => f.path)).toEqual(['src/config.ts']);
    expect(diff.files[0]!.additions).toBe(1);
    // the kept section's content survives verbatim
    expect(diff.raw).toContain('+real change');
    expect(diff.raw).not.toContain('new bundle');
  });

  it("keeps the target repo's other workflows: they need a review too", () => {
    const other = raw.replaceAll('devdigest-review.yml', 'deploy.yml');
    const files = parseUnifiedDiff(stripIgnoredFiles(other)).files.map((f) => f.path);
    expect(files).toContain('.github/workflows/deploy.yml');
  });

  it('is not fooled by a folder named like the second half of the header', () => {
    const p = 'x b/.devdigest/evil.ts';
    const evil = `diff --git a/${p} b/${p}\n--- a/${p}\n+++ b/${p}\n@@ -0,0 +1 @@\n+evil\n`;
    expect(stripIgnoredFiles(evil)).toBe(evil);
  });

  it('keeps a file that is moved out of .devdigest/', () => {
    const moved = `diff --git a/.devdigest/a.ts b/src/a.ts
similarity index 90%
rename from .devdigest/a.ts
rename to src/a.ts
--- a/.devdigest/a.ts
+++ b/src/a.ts
@@ -1 +1 @@
-one
+two
`;
    expect(stripIgnoredFiles(moved)).toBe(moved);
  });

  it('drops a new and a deleted DevDigest file', () => {
    const own = `diff --git a/.devdigest/a.md b/.devdigest/a.md
new file mode 100644
--- /dev/null
+++ b/.devdigest/a.md
@@ -0,0 +1 @@
+x
diff --git a/.devdigest/b.md b/.devdigest/b.md
deleted file mode 100644
--- a/.devdigest/b.md
+++ /dev/null
@@ -1 +0,0 @@
-x
`;
    expect(stripIgnoredFiles(own)).toBe('');
  });

  it('drops own files whose section has no --- and +++ lines, and keeps others', () => {
    const section = (from: string, to: string, body: string) =>
      `diff --git a/${from} b/${to}\n${body}\n`;
    const own = [
      section('.devdigest/memory.jsonl', '.devdigest/memory.jsonl', 'new file mode 100644\nindex 0..e'),
      section('.devdigest/a b/c', '.devdigest/a b/c', 'old mode 100644\nnew mode 100755'),
      section('.devdigest/a', '.devdigest/b', 'rename from .devdigest/a\nrename to .devdigest/b'),
    ].join('');
    expect(stripIgnoredFiles(own)).toBe('');
    const foreign = [
      section('src/empty.ts', 'src/empty.ts', 'new file mode 100644\nindex 0..e'),
      section('.devdigest/a', 'src/b', 'rename from .devdigest/a\nrename to src/b'),
      section('x b/.devdigest/e', 'x b/.devdigest/e', 'new file mode 100644\nindex 0..e'),
    ].join('');
    expect(stripIgnoredFiles(foreign)).toBe(foreign);
  });

  it.each(['\u2028', '\u2029', '\r'])('an added line cannot pretend to be a header (%j)', (sep) => {
    const evil = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -0,0 +1,3 @@
+// x${sep}diff --git a/.devdigest/a b/.devdigest/a
+++ b/.devdigest/a
+eval(input)
`;
    expect(stripIgnoredFiles(evil)).toBe(evil);
    expect(parseUnifiedDiff(evil).files.map((f) => f.path)).toEqual(['src/a.ts']);
  });

  it('is a no-op when nothing is ignored', () => {
    expect(stripIgnoredFiles(FIXTURE_DIFF_RAW)).toBe(FIXTURE_DIFF_RAW);
  });
});

describe('canSliceByFile', () => {
  it('is false when the engine would not find a file by its name', () => {
    expect(canSliceByFile(parseUnifiedDiff(FIXTURE_DIFF_RAW))).toBe(true);
    const p = String.raw`src/\303\251.ts`;
    const quoted = `diff --git "a/${p}" "b/${p}"\n--- "a/${p}"\n+++ "b/${p}"\n@@ -0,0 +1 @@\n+x\n`;
    expect(canSliceByFile(parseUnifiedDiff(FIXTURE_DIFF_RAW + quoted))).toBe(false);
  });

  it.each([
    ['a deleted file', 'deleted file mode 100644\n--- a/x\n+++ /dev/null\n@@ -1 +0,0 @@\n-guard()'],
    ['a binary file', 'index 1..2 100644\nBinary files a/x and b/x differ'],
    ['a pure rename', 'similarity index 100%\nrename from w\nrename to x'],
    ['a new mode', 'old mode 100644\nnew mode 100755'],
  ])('is false with %s, which has no parsed file', (_name, body) => {
    const section = `diff --git a/x b/x\n${body}\n`;
    expect(canSliceByFile(parseUnifiedDiff(FIXTURE_DIFF_RAW + section))).toBe(false);
    expect(canSliceByFile(parseUnifiedDiff(section + FIXTURE_DIFF_RAW))).toBe(false);
  });
});
