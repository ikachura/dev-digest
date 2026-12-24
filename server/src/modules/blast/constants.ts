/**
 * Blast radius rules (specs/hw04-blast-radius.md). The caller cap is not here: it
 * is `MAX_CALLERS_PER_SYMBOL` in repo-intel/constants.ts, applied by the facade.
 */

/**
 * Test files (glob semantics: smart-diff/constants.ts). They are real callers, but
 * routes and jobs mentioned in them are fixtures, so their facts are dropped.
 */
export const TEST_FILE_PATTERNS = [
  '**/test/**',
  '**/tests/**',
  '**/__tests__/**',
  '**/e2e/**',
  '*.test.*',
  '*.spec.*',
] as const;

export const NO_FILES_SUMMARY = 'No changed files are stored for this pull request.';
export const NO_INDEX_SUMMARY = 'Impact is unknown: the repository index is not available.';
export const PARTIAL_INDEX_NOTE = 'The index is incomplete, so callers may be missing.';

/** Merged pull requests compared for "Prior PRs touching these files" (GitHub allows 100). */
export const HISTORY_PULLS = 50;

/** Every `/history` read is one or more GitHub requests. */
export const HISTORY_RATE_LIMIT = { max: 30, timeWindow: '1 minute' } as const;
