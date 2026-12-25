import type { BlastRadius } from '@devdigest/shared';

/** Which files a brief may name, and which of their lines. Pure. */

/** A stored file of the PR. */
export interface BriefFile {
  path: string;
  additions: number;
  deletions: number;
  patch: string | null;
}

export interface AllowedFile {
  /** `map` = a caller outside of the PR; its lines belong to the default branch. */
  source: 'pr' | 'map';
  /** Known lines, sorted and unique. */
  lines: number[];
}
export type AllowedFiles = ReadonlyMap<string, AllowedFile>;

const HUNK_HEADER = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/**
 * New-side numbers of the lines a patch adds. A hunk that only removes lines gives,
 * for each group of them, the unchanged line right after it, or else right before it.
 */
export function knownLines(patch: string | null): number[] {
  const known = new Set<number>();
  const rows = (patch ?? '').split('\n');
  let at = 0;
  while (at < rows.length) {
    const header = HUNK_HEADER.exec(rows[at++]!);
    if (!header) continue;
    // Lengths, not prefixes, say where a hunk ends: a removed "-- x" looks like a header.
    let oldLeft = Number(header[1] ?? 1);
    let next = Number(header[2]);
    let newLeft = Number(header[3] ?? 1);
    const added: number[] = [];
    const besideRemoved: number[] = [];
    let before: number | null = null;
    let inGroup = false;
    const endGroup = (after: number | null) => {
      const beside = after ?? before;
      if (inGroup && beside !== null) besideRemoved.push(beside);
      inGroup = false;
    };
    while (at < rows.length && (oldLeft > 0 || newLeft > 0)) {
      const mark = rows[at]![0];
      if (mark === '@') break; // a cut or broken patch: the next hunk starts here
      at++;
      if (mark === '\\') continue; // "\ No newline at end of file"
      if (mark === '-') {
        oldLeft--;
        inGroup = true;
      } else if (mark === '+') {
        newLeft--;
        added.push(next++);
      } else {
        oldLeft--;
        newLeft--;
        endGroup(next);
        before = next++;
      }
    }
    endGroup(null);
    for (const line of added.length > 0 ? added : besideRemoved) known.add(line);
  }
  return sorted(known);
}

/** A refresh of the PR can store a file twice; the first row counts. */
export function uniqueFiles<T extends { path: string }>(files: readonly T[]): T[] {
  const byPath = new Map<string, T>();
  for (const file of files) if (!byPath.has(file.path)) byPath.set(file.path, file);
  return [...byPath.values()];
}

/**
 * PR files, and files with a caller in the blast radius map. A file that is both is a
 * PR file: its caller lines belong to the default branch and do not count.
 */
export function allowedFiles(prFiles: readonly BriefFile[], blast: BlastRadius): AllowedFiles {
  const allowed = new Map<string, AllowedFile>();
  for (const { path, patch } of uniqueFiles(prFiles)) {
    allowed.set(path, { source: 'pr', lines: knownLines(patch) });
  }
  const callers = new Map<string, Set<number>>();
  for (const { file, line } of blast.downstream.flatMap((impact) => impact.callers)) {
    if (allowed.has(file)) continue;
    const lines = callers.get(file) ?? new Set();
    if (line > 0) lines.add(line);
    callers.set(file, lines);
  }
  for (const [path, lines] of callers) allowed.set(path, { source: 'map', lines: sorted(lines) });
  return allowed;
}

function sorted(lines: Iterable<number>): number[] {
  return [...lines].sort((a, b) => a - b);
}
