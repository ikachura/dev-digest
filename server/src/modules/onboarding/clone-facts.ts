import { readdir } from 'node:fs/promises';
import { readContainedFileResult } from '../../platform/contained-read.js';
import { EXCLUDED_DIRS } from '../repo-intel/constants.js';
import { walkClone, type WalkStats } from '../repo-intel/pipeline/walk.js';
import { COMPOSE_FILES, ENV_EXAMPLE_FILE, LOCK_FILES } from './constants.js';
import { cleanText } from './tour.domain.js';

/**
 * Facts read from the files of a local clone. The clone is untrusted: every file is
 * read through the contained read, so a committed symlink cannot lead outside.
 */

export interface CloneFacts {
  /** Files of the root that decide the run commands. */
  rootFiles: string[];
  /** Names of the scripts in the root `package.json`. */
  scripts: string[];
  dependencies: string[];
  /** Top-level folders, without hidden and generated ones. */
  folders: string[];
  readme: string | null;
}

const COMMAND_FILES = [
  'package.json',
  ...LOCK_FILES.map(([file]) => file),
  ENV_EXAMPLE_FILE,
  ...COMPOSE_FILES,
];

/** Source files of the clone, counted before the size and number limits of the index. */
export async function sourceFileStats(root: string): Promise<WalkStats> {
  return (await walkClone(root)).stats;
}

/** Whether a repository-relative path is a file of the clone, of any size. */
export function existsIn(root: string): (path: string) => Promise<boolean> {
  return async (path) => {
    const result = await readContainedFileResult(root, path, { maxBytes: 0 }); // reads no content
    return result.ok || result.reason !== 'not_found';
  };
}

export async function readCloneFacts(root: string): Promise<CloneFacts> {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const exists = existsIn(root);
  const present = await Promise.all(COMMAND_FILES.map(exists));
  const manifest = await readManifest(root);
  return {
    rootFiles: COMMAND_FILES.filter((_, i) => present[i]),
    scripts: textKeys(manifest.scripts),
    dependencies: textKeys(manifest.dependencies).map(cleanText),
    folders: entries
      .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .filter((name) => !(EXCLUDED_DIRS as readonly string[]).includes(name))
      .sort(),
    readme: await readReadme(
      root,
      entries.map((e) => e.name),
    ),
  };
}

async function readManifest(root: string): Promise<Record<string, unknown>> {
  const file = await readContainedFileResult(root, 'package.json');
  if (!file.ok) return {};
  try {
    const json: unknown = JSON.parse(file.text);
    return isRecord(json) ? json : {};
  } catch {
    return {};
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Keys with a text value: npm ignores the others. */
function textKeys(value: unknown): string[] {
  if (!isRecord(value)) return [];
  return Object.keys(value).filter((key) => typeof value[key] === 'string');
}

async function readReadme(root: string, names: string[]): Promise<string | null> {
  const name = names.filter((n) => /^readme(\.(md|markdown|mdx|rst|txt))?$/i.test(n)).sort()[0];
  if (!name) return null;
  const file = await readContainedFileResult(root, name);
  // A NUL means that it is not a text file (UTF-16, for example).
  return file.ok && !file.text.includes('\0') ? file.text : null;
}
