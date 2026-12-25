import { readFile, realpath, stat } from 'node:fs/promises';
import { isAbsolute, resolve, sep } from 'node:path';

/** Upper bound for a single file read off a checkout (sources, configs, docs). */
export const MAX_CHECKOUT_FILE_BYTES = 2 * 1024 * 1024;

export type ContainedReadResult =
  | { ok: true; text: string; size: number }
  | { ok: false; reason: 'not_found' | 'too_large' | 'unreadable' };

/** Errors that mean "there is no such file", as opposed to "it can't be read". */
const NOT_FOUND_CODES = new Set(['ENOENT', 'ENOTDIR', 'ENAMETOOLONG']);

/**
 * Read a repository-relative file from a clone, or say why it was refused.
 * A cloned repo is untrusted input — it can commit a symlink such as
 * `src/config.ts -> ../../../.env` that a plain `readFile(join(clone, rel))`
 * follows straight out of the checkout and into prompts, traces and the index.
 * Here the path must resolve (after symlinks) inside the clone, be a regular
 * file, and be at most `maxBytes`.
 *
 * A path that leads outside the clone, or to something that is not a regular
 * file, is `not_found`: the caller must not learn what exists out there.
 */
export async function readContainedFileResult(
  cloneRoot: string,
  rel: string,
  opts: { maxBytes?: number } = {},
): Promise<ContainedReadResult> {
  const maxBytes = opts.maxBytes ?? MAX_CHECKOUT_FILE_BYTES;
  if (!rel || isAbsolute(rel) || rel.includes('\0')) return { ok: false, reason: 'not_found' };
  try {
    const realRoot = await realpath(cloneRoot);
    const real = await realpath(resolve(realRoot, rel));
    if (real === realRoot || !real.startsWith(realRoot.endsWith(sep) ? realRoot : realRoot + sep)) {
      return { ok: false, reason: 'not_found' };
    }
    const info = await stat(real);
    if (!info.isFile()) return { ok: false, reason: 'not_found' };
    if (info.size > maxBytes) return { ok: false, reason: 'too_large' };
    return { ok: true, text: await readFile(real, 'utf8'), size: info.size };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code ?? '';
    return { ok: false, reason: NOT_FOUND_CODES.has(code) ? 'not_found' : 'unreadable' };
  }
}

/**
 * `readContainedFileResult` for callers that treat every refusal (escape,
 * missing, directory, too big, unreadable) the same way: `null` means "skip
 * this file".
 */
export async function readContainedFile(
  cloneRoot: string,
  rel: string,
  opts: { maxBytes?: number } = {},
): Promise<string | null> {
  const result = await readContainedFileResult(cloneRoot, rel, opts);
  return result.ok ? result.text : null;
}
