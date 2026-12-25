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

export const TOUR_SCHEMA_NAME = 'OnboardingTour';
export const TOUR_PROMPT_FILE = 'onboarding.system.md';
/** One answer per generation: an invalid one is never sent back for repair (AC-8). */
export const TOUR_LLM = { maxTokens: 8000, temperature: 0.2, maxRetries: 0 } as const;

/** System and user message together, as in the Intent layer. */
export const MODEL_INPUT_MAX_CHARS = 32_000;
/**
 * Room for each block of the user message, after escaping. The repo map gets what is
 * left, about 6,000 characters.
 */
export const BLOCK_MAX_CHARS = {
  readme: 8000,
  dependencies: 2000,
  folders: 1000,
  files: 4000,
} as const;
/** One line about one file: path, found fact and declared names. */
export const FILE_LINE_MAX_CHARS = 480;

export const DIAGRAM_MAX_NODES = 12;
export const DIAGRAM_LABEL_MAX_CHARS = 60;

export const GENERATE_RATE_LIMIT = { max: 5, timeWindow: '1 minute' } as const;
