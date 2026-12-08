/**
 * Skills module constants: versioning, import limits and error codes.
 */

/** A new skill starts at version 1 (with a matching skill_versions snapshot). */
export const INITIAL_SKILL_VERSION = 1;

/** Default source of a skill created without one. */
export const DEFAULT_SKILL_SOURCE = 'manual' as const;

/** Max decoded size of an imported file (.md or .zip). */
export const MAX_IMPORT_BYTES = 1_048_576;

/** Route body cap for the import preview: base64 (≈4/3 of 1 MB) + JSON envelope. */
export const IMPORT_BODY_LIMIT = 1_600_000;

/** Import from URL: request timeout and the most redirects followed. */
export const URL_FETCH_TIMEOUT_MS = 10_000;
export const URL_MAX_REDIRECTS = 3;

/** Zip-bomb guards. */
export const ZIP_MAX_ENTRIES = 200;
export const ZIP_MAX_TOTAL_UNCOMPRESSED = 5 * 1_048_576;
export const ZIP_MAX_ENTRY_UNCOMPRESSED = 1_048_576;

/** Max length of a skill name (mirrors the SkillName contract). */
export const SKILL_NAME_MAX = 64;
/** Max length of a skill description (mirrors the SkillInput contract). */
export const SKILL_DESCRIPTION_MAX = 500;
/** Max length of a skill body (mirrors the SkillInput contract). */
export const SKILL_BODY_MAX = 50_000;

/** Fallback name when nothing usable can be derived from the file. */
export const FALLBACK_SKILL_NAME = 'imported-skill';

/** Stable API error codes of the skills module. */
export const SkillErrorCode = {
  nameTaken: 'skill_name_taken',
  unsupportedFile: 'unsupported_file',
  fileTooLarge: 'file_too_large',
  invalidBase64: 'invalid_base64',
  notText: 'not_text',
  emptySkill: 'empty_skill',
  noSkillMarkdown: 'no_skill_markdown',
  invalidArchive: 'invalid_archive',
  unsupportedArchive: 'unsupported_archive',
  encryptedArchive: 'encrypted_archive',
  archiveTooLarge: 'archive_too_large',
  invalidUrl: 'invalid_url',
  urlNotAllowed: 'url_not_allowed',
  fetchFailed: 'fetch_failed',
} as const;
