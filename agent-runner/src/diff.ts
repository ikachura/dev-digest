import type { UnifiedDiff, DiffHunk } from '@devdigest/shared';

/**
 * DevDigest's own exported files: configuration, runner and the generated workflow.
 * They are not reviewed, and a PR with only such files passes (SPEC-09 AC-26), so the
 * match is exact: `.devdigest-other/` and `devdigest-review.yml.yml` are not ours.
 */
export function isOwnFile(path: string): boolean {
  return path.startsWith('.devdigest/') || path === '.github/workflows/devdigest-review.yml';
}

/**
 * A path as git prints it in a diff header, without quotes. Git quotes names with
 * special or non-ASCII characters and writes their bytes as octal escapes:
 * `"b/src/\303\251.ts"` is `b/src/é.ts`. After a name with a space it adds a tab.
 */
function unquote(printed: string): string {
  let p = printed.replace(/\t$/, '');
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
  return p;
}

/** The same without the `a/` or `b/` side. */
export function headerPath(printed: string): string {
  return unquote(printed).replace(/^[ab]\//, '');
}

/**
 * Remove whole `diff --git` sections of DevDigest's own files from a raw unified diff.
 * The raw text matters: a single-pass review sends it to the model as it is.
 *
 * A section goes only when BOTH its sides are own files, so moving a file into or out
 * of `.devdigest/` stays visible. A section without readable names is kept.
 *
 * Only a line feed ends a line here. `^` with the `m` flag also matches after a U+2028
 * or a CR inside a line, so an added line could pretend to be a header of an own file
 * and hide the changes after it from the review.
 */
export function stripIgnoredFiles(raw: string): string {
  return raw
    .split(/(?<=\n)(?=diff --git )/)
    .filter((section) => {
      const paths = sectionPaths(section);
      return paths.length === 0 || !paths.every(isOwnFile);
    })
    .join('');
}

/** Old and new path of one `diff --git` section, from its header lines only. */
function sectionPaths(section: string): string[] {
  const [first = '', ...lines] = section.split('\n');
  const paths: string[] = [];
  for (const line of lines) {
    if (line.startsWith('@@ ')) break;
    const side = line.match(/^(?:---|\+\+\+) ([^]*)$/)?.[1];
    if (side !== undefined && side !== '/dev/null') paths.push(headerPath(side));
    const moved = line.match(/^(?:rename|copy) (?:from|to) ([^]*)$/)?.[1];
    if (moved !== undefined) paths.push(unquote(moved));
  }
  if (paths.length > 0) return paths;

  // An empty or binary file, or a new mode: only the first line has the name, twice.
  // `a/x b/y` cannot be split safely (a folder may be named `x b`), two equal halves can.
  const names = first.slice('diff --git '.length);
  const half = (names.length - 1) / 2;
  const [a, b] = [unquote(names.slice(0, half)), unquote(names.slice(half + 1))];
  return a.startsWith('a/') && b === `b/${a.slice(2)}` ? [a.slice(2)] : [];
}

/**
 * Can the engine cut this diff into files without losing a change? It sends one part
 * for each parsed file and finds it by the plain path in the `diff --git` line. Lost
 * would be a quoted name, and every section the parser gives no file for: a deleted
 * file, a binary file, a pure rename or a new mode. The model would never see them,
 * and the review could pass. When this is false, send the whole raw text at once.
 */
export function canSliceByFile(diff: UnifiedDiff): boolean {
  const headers = diff.raw.split('\n').filter((l) => l.startsWith('diff --git '));
  return (
    headers.length === diff.files.length &&
    diff.files.every((f, i) => headers[i]!.endsWith(` b/${f.path}`))
  );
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
      const printed = line.slice(4);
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
