import { SkillName } from '@devdigest/shared';
import { FALLBACK_SKILL_NAME, SKILL_NAME_MAX } from './constants.js';

/**
 * Pure rules of the skills module (no I/O).
 */

/** The versioned fields of a skill: what a snapshot captures and Restore brings back. */
export interface VersionedSkillFields {
  name: string;
  description: string;
  type: string;
  body: string;
}

const VERSIONED_KEYS = ['name', 'description', 'type', 'body'] as const;

/**
 * An update bumps the version iff it carries a name, description, type or body
 * that differs from the stored one. `enabled` never bumps.
 */
export function isVersionedChange(
  current: VersionedSkillFields,
  patch: Partial<VersionedSkillFields>,
): boolean {
  return VERSIONED_KEYS.some((k) => patch[k] !== undefined && patch[k] !== current[k]);
}

/** True when `name` is a valid skill name (kebab-case slug, ≤ 64 chars). */
export function isValidSkillName(name: string): boolean {
  return SkillName.safeParse(name).success;
}

/**
 * Turn arbitrary text (a file name, a frontmatter `name`) into a skill-name
 * slug: lowercase ASCII letters/digits separated by single dashes, ≤ 64 chars.
 * Returns '' when nothing usable is left.
 */
export function slugifySkillName(raw: string): string {
  const slug = raw
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug.slice(0, SKILL_NAME_MAX).replace(/-+$/g, '');
}

/** Slugify with a guaranteed-valid fallback. */
export function toSkillNameOrFallback(raw: string): string {
  const slug = slugifySkillName(raw);
  return isValidSkillName(slug) ? slug : FALLBACK_SKILL_NAME;
}
