import type { UnifiedDiff, DiffHunk } from '@devdigest/shared';

/**
 * Repo-relative path prefixes whose diff sections are dropped BEFORE review.
 * These are DevDigest's own exported artifacts, not the target repo's code:
 *
 *  - `.devdigest/` — the checked-in agent config AND the ncc runner bundle
 *    (`.devdigest/runner/index.js`), a single minified megafile. GitHub rejects
 *    an inline comment on such a file with 422 "diff too large" and — because a
 *    review is all-or-nothing — fails the ENTIRE review. This prefix is the fix
 *    for that 422; it only ever appears in the diff of the export/update PR
 *    itself, but that PR would otherwise never post a passing review.
 *  - `.github/workflows/devdigest-review.yml` — the generated workflow; reviewing
 *    our own generated CI YAML is pure noise. Only this file: the target repo's
 *    other workflows are its own code and must be reviewed.
 *
 * Stripping them from the RAW diff (not just the parsed file list) matters:
 * single-pass review feeds `diff.raw` straight to the model
 * (`reviewer-core/review/run.ts`), so filtering only `files` would still spend
 * tokens on — and let the model cite — the ignored paths.
 */
export const IGNORED_DIFF_PREFIXES = ['.devdigest/', '.github/workflows/devdigest-review.yml'] as const;

/**
 * A path as git prints it in a diff header, without quotes and the `a/` or `b/`
 * side. Git quotes names with special or non-ASCII characters and writes their
 * bytes as octal escapes: `"b/src/\303\251.ts"` is `src/é.ts`.
 */
export function headerPath(printed: string): string {
  let p = printed.trim();
  if (p.startsWith('"') && p.endsWith('"') && p.length > 1) {
    const escapes: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, '\\': 92 };
    const bytes: Buffer[] = [];
    for (const m of p.slice(1, -1).matchAll(/\\([0-7]{3})|\\(.)|([^\\]+)/g)) {
      if (m[1]) bytes.push(Buffer.from([parseInt(m[1], 8) & 0xff]));
      else if (m[2]) bytes.push(Buffer.from([escapes[m[2]] ?? m[2].charCodeAt(0)]));
      else bytes.push(Buffer.from(m[3] ?? '', 'utf8'));
    }
    p = Buffer.concat(bytes).toString('utf8');
  }
  return p.replace(/^[ab]\//, '');
}

function isIgnoredDiffPath(path: string): boolean {
  return IGNORED_DIFF_PREFIXES.some((prefix) => path.startsWith(prefix));
}

/**
 * Remove whole `diff --git` sections for ignored paths from a raw unified diff,
 * keeping the raw text and the later-parsed file list consistent.
 *
 * A section goes only when BOTH its sides are ignored paths, so moving a file
 * into or out of `.devdigest/` stays visible. The `diff --git a/x b/y` line is
 * ambiguous (a folder may be named `x b`), so the names come from the lines
 * after it; a section without them (mode change, binary) is kept.
 */
export function stripIgnoredFiles(raw: string): string {
  return raw
    .split(/^(?=diff --git )/m)
    .filter((section) => {
      const paths = sectionPaths(section);
      return paths.length === 0 || !paths.every(isIgnoredDiffPath);
    })
    .join('');
}

/** Old and new path of one `diff --git` section, from its header lines only. */
function sectionPaths(section: string): string[] {
  const paths: string[] = [];
  for (const line of section.split('\n')) {
    if (line.startsWith('@@ ')) break;
    const m = line.match(/^(?:--- |\+\+\+ )(.*)$/);
    if (m && m[1]!.trim() !== '/dev/null') paths.push(headerPath(m[1]!));
  }
  return paths;
}

/**
 * Minimal unified-diff parser — a self-contained agent-runner copy of the
 * server's `git/diff-parser.ts` (not importable here: it lives outside this
 * package's owned paths and the bundle must stay self-contained, importing
 * nothing from `node_modules/@devdigest/*` or sibling packages at runtime).
 * Produces the exact `UnifiedDiff` shape the citation-grounding gate
 * (`groundFindings`, reviewer-core) needs: per-file hunks + the set of
 * new-side line numbers each hunk covers.
 *
 * Handles standard unified diff output as returned by GitHub's
 * `Accept: application/vnd.github.v3.diff` PR endpoint:
 *   diff --git a/path b/path
 *   --- a/path
 *   +++ b/path
 *   @@ -oldStart,oldLines +newStart,newLines @@
 */
export function parseUnifiedDiff(raw: string): UnifiedDiff {
  const files: UnifiedDiff['files'] = [];
  const lines = raw.split('\n');
  // A diff string that ends with a trailing newline (the overwhelmingly common
  // case — `git diff`/GitHub's diff endpoint always terminate the last line)
  // produces one extra empty element from `split('\n')`. Without dropping it,
  // that phantom "line" gets counted as a context line, over-extending the
  // last hunk's new-side line coverage by one — which would make the
  // citation-grounding gate too lenient (accepting a finding one line past
  // the real hunk).
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();

  let current: UnifiedDiff['files'][number] | null = null;
  let hunk: DiffHunk | null = null;
  let newLineCursor = 0;

  const flushHunk = () => {
    if (current && hunk) current.hunks.push(hunk);
    hunk = null;
  };
  const flushFile = () => {
    flushHunk();
    if (current) files.push(current);
    current = null;
  };

  for (const line of lines) {
    if (line.startsWith('diff --git')) {
      flushFile();
      current = { path: '', additions: 0, deletions: 0, hunks: [] };
      continue;
    }
    // File headers come before the first hunk. Inside a hunk the same text is a
    // changed line (`-- sql comment` removed shows up as `--- sql comment`).
    if (!hunk && line.startsWith('+++ ')) {
      if (!current) current = { path: '', additions: 0, deletions: 0, hunks: [] };
      const printed = line.slice(4).trim();
      if (printed !== '/dev/null') current.path = headerPath(printed);
      continue;
    }
    if (!hunk && line.startsWith('--- ')) continue;
    const hh = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (hh) {
      flushHunk();
      const newStart = Number(hh[3]);
      const newLines = hh[4] ? Number(hh[4]) : 1;
      hunk = {
        file: current?.path ?? '',
        oldStart: Number(hh[1]),
        oldLines: hh[2] ? Number(hh[2]) : 1,
        newStart,
        newLines,
        newLineNumbers: [],
      };
      newLineCursor = newStart;
      continue;
    }
    if (!current || !hunk) continue;
    // `\ No newline at end of file` is a marker, not a line of the file.
    if (line.startsWith('\\')) continue;
    if (line.startsWith('+')) {
      current.additions++;
      hunk.newLineNumbers.push(newLineCursor);
      newLineCursor++;
    } else if (line.startsWith('-')) {
      current.deletions++;
      // deletion: no new-side line consumed
    } else {
      // context line: advances new-side cursor and counts as covered
      hunk.newLineNumbers.push(newLineCursor);
      newLineCursor++;
    }
  }
  flushFile();

  return { raw, files: files.filter((f) => f.path) };
}
