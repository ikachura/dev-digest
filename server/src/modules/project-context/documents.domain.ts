import { EXCLUDED_DIRS } from '../repo-intel/constants.js';

/** Which files of a clone are project documents. Pure. */

const EXCLUDED: ReadonlySet<string> = new Set(EXCLUDED_DIRS);

/** Folders that are never searched, at any depth. */
export function isExcludedFolder(name: string): boolean {
  return EXCLUDED.has(name);
}

/**
 * The search folder nearest to the file (`docs/specs/a.md` → `specs`), or null
 * when the file is not a document: not `.md`, not below a search folder, or
 * inside an excluded folder.
 */
export function documentType(path: string, folders: readonly string[]): string | null {
  if (!path.endsWith('.md')) return null;
  const parents = path.split('/').slice(0, -1);
  if (parents.some(isExcludedFolder)) return null;
  return parents.reverse().find((name) => folders.includes(name)) ?? null;
}

/** By code unit: the same order on every machine, whatever its locale. */
export function comparePaths(a: { path: string }, b: { path: string }): number {
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}
