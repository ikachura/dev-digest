import { readFileSync } from 'node:fs';
import path from 'node:path';
import { RunnerError, errorKind } from './errors.js';

/** A slug becomes a file name: nothing that could leave its folder. */
export const isSlug = (slug: string): boolean => /^[a-z0-9][a-z0-9_-]*$/i.test(slug);

/**
 * Loads the checked-in `.devdigest/skills/<slug>.md` bodies referenced by the
 * manifest's `skills` slugs, in order. These are RESOLVED skill bodies (not
 * slugs) — `reviewPullRequest` (reviewer-core) takes strings, exactly like the
 * studio resolves slugs to DB rows before calling the same engine (parity:
 * both callers hand the engine already-resolved bodies).
 */
export function loadSkillBodies(
  devdigestDir: string,
  slugs: readonly string[],
  readFile: typeof readFileSync = readFileSync,
): string[] {
  return slugs.map((slug, i) => {
    if (!isSlug(slug)) throw new RunnerError(`Invalid skill slug in the manifest: skills.${i}`);
    try {
      return readFile(path.join(devdigestDir, 'skills', `${slug}.md`), 'utf8') as unknown as string;
    } catch (err) {
      throw new RunnerError(`Cannot read the skill file skills/${slug}.md (${errorKind(err)})`);
    }
  });
}
