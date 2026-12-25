/** Onboarding tour rules (specs/SPEC-02-onboarding-generator.md). */

/** Most files in each list of the tour. */
export const CRITICAL_PATHS_LIMIT = 5;
export const READING_PATH_LIMIT = 8;
export const FIRST_TASKS_LIMIT = 3;
/** How many files of the reading order are searched for first tasks. */
export const TASK_SEARCH_LIMIT = 50;

export const TASK_COMMENT_MAX_CHARS = 200;

/**
 * Files that are not worth reading first: configuration, type declarations and
 * migrations (glob semantics: smart-diff/constants.ts). Tests: `isTestFile`.
 */
export const NOT_READING_PATTERNS = [
  '*.d.ts',
  '*.config.*',
  '.*rc.*',
  'vitest.*',
  'jest.*',
  '**/migrations/**',
  '**/__mocks__/**',
  '**/__fixtures__/**',
] as const;

/** Lock file → package manager; the first one found wins. */
export const LOCK_FILES = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['package-lock.json', 'npm'],
] as const;

export const ENV_EXAMPLE_FILE = '.env.example';

export const COMPOSE_FILES = [
  'compose.yaml',
  'compose.yml',
  'docker-compose.yaml',
  'docker-compose.yml',
] as const;
