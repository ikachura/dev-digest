import type { UnifiedDiff, DiffHunk } from './adapters.js';

/**
 * Minimal unified-diff parser. Extracts per-file hunks and the set of new-side
 * line numbers each hunk covers — exactly what the citation-grounding gate
 * needs (file:line must intersect a real hunk).
 *
 * Handles standard `git diff` output:
 *   diff --git a/path b/path
 *   --- a/path
 *   +++ b/path
 *   @@ -oldStart,oldLines +newStart,newLines @@
 */
export function parseUnifiedDiff(raw: string): UnifiedDiff {
  const files: UnifiedDiff['files'] = [];
  const lines = raw.split('\n');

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
      // path resolved from +++ line below; placeholder for now
      current = { path: '', additions: 0, deletions: 0, hunks: [] };
      continue;
    }
    if (line.startsWith('+++ ')) {
      if (!current) current = { path: '', additions: 0, deletions: 0, hunks: [] };
      const p = line.slice(4).replace(/^b\//, '').trim();
      current.path = p === '/dev/null' ? current.path : p;
      continue;
    }
    if (line.startsWith('--- ')) continue;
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
    if (line.startsWith('+') && !line.startsWith('+++')) {
      current.additions++;
      hunk.newLineNumbers.push(newLineCursor);
      newLineCursor++;
    } else if (line.startsWith('-') && !line.startsWith('---')) {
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

/** Largest number a Postgres `integer` column holds; real line numbers are far below it. */
const MAX_LINE_NUMBER = 2 ** 31 - 1;

/**
 * `newSideLines` reads no longer text. Equal to `EVAL_LIMITS.diff_bytes`, which this file
 * cannot import at run time (Next does not resolve `./eval-rules.js`). A text with more
 * characters than this always has more bytes too, so `checkEvalCase` refuses it by its size.
 */
const MAX_DIFF_CHARS = 64 * 1024;

export interface NewSideLines {
  /** Path → new-side line numbers of its hunks; empty for a file without a hunk. */
  files: Map<string, Set<number>>;
  /**
   * A hunk declares new-side lines but has none, a header has an impossible number, or a line
   * inside a file looks like the name of the next one.
   */
  unreadable: boolean;
}

const isBlank = (line: string | undefined) => line === '' || line === '\r';

/**
 * The lines of the diff that a finding can point to. The same parser as the grounding gate,
 * but without the lines that it takes for context although they are not lines of the file:
 * "\ No newline at end of file", and empty lines before the next file and at the end.
 *
 * A hunk that only deletes lines stands for its declared start line, as in the grounding
 * gate. Nothing here loops over a number that the diff only declares.
 */
export function newSideLines(raw: string): NewSideLines {
  const files = new Map<string, Set<number>>();
  if (raw.length > MAX_DIFF_CHARS) return { files, unreadable: true };

  const kept: string[] = [];
  const dropBlankEnd = () => {
    while (kept.length > 0 && isBlank(kept[kept.length - 1])) kept.pop();
  };
  let unreadable = false;
  let inHunk = false;
  for (const line of raw.split('\n')) {
    if (line.startsWith('\\')) continue;
    if (line.startsWith('diff --git')) {
      dropBlankEnd();
      inHunk = false;
    }
    // The parser renames the current file here. It is either a second file of a plain diff
    // or an added line that begins with "++ ", and the two cannot be told apart.
    if (inHunk && line.startsWith('+++ ')) unreadable = true;
    const header = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (header) inHunk = true;
    if (header?.slice(1).some((n) => Number(n ?? 0) > MAX_LINE_NUMBER)) unreadable = true;
    kept.push(line);
  }
  dropBlankEnd();

  for (const file of parseUnifiedDiff(kept.join('\n')).files) {
    const lines = new Set<number>();
    for (const hunk of file.hunks) {
      if (hunk.newLineNumbers.length > 0) {
        for (const n of hunk.newLineNumbers) lines.add(n);
      } else if (hunk.newLines > 0) {
        unreadable = true;
      } else {
        lines.add(hunk.newStart);
      }
    }
    // The last section of a path wins, as in the grounding gate.
    files.set(file.path, lines);
  }
  return { files, unreadable };
}
