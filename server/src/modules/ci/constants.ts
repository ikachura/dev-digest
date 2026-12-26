import { CI_WORKFLOW_MAX_BYTES } from '@devdigest/shared';

/** Export to CI (SPEC-09): names shared by the export, the workflow and the reading of results. */

/** Belongs to DevDigest: every export may start it again from the default branch. */
export const EXPORT_BRANCH = 'devdigest/ci';
export const PR_TITLE = 'Add DevDigest CI review';

export const WORKFLOW_FILE = 'devdigest-review.yml';
export const WORKFLOW_PATH = `.github/workflows/${WORKFLOW_FILE}`;
export const DEVDIGEST_DIR = '.devdigest';
/** `.mjs`: Node loads it as ESM whatever the root package.json says. */
export const RUNNER_PATH = `${DEVDIGEST_DIR}/runner/index.mjs`;
export const MEMORY_PATH = `${DEVDIGEST_DIR}/memory.jsonl`;

/** Users make this name a required check, so it must never change. */
export const CHECK_NAME = 'DevDigest review';
export const SECRET_NAME = 'OPENROUTER_API_KEY';

/** The only file of the result artifact. */
export const RESULT_FILE = 'devdigest-result.json';
/** One artifact per attempt, so an old result never passes for a new attempt. */
export const artifactName = (attempt: number | string): string => `devdigest-result-${attempt}`;

/** Run from the root of the DevDigest checkout. */
export const BUILD_COMMAND = 'cd agent-runner && npm run build';

export const MAX_WORKFLOW_BYTES = CI_WORKFLOW_MAX_BYTES;
export const WORKFLOW_CHECK_TIMEOUT_MS = 10_000;
/** For the artifact's zip and for the result inside it. */
export const MAX_RESULT_BYTES = 64 * 1024;

export const RUN_WINDOW_DAYS = 30;
export const RUNS_PER_REPO = 50;
export const RUN_READ_CONCURRENCY = 5;
/** GitHub is asked about one repository at most once in this time, except on Refresh. */
export const READ_INTERVAL_MS = 60_000;
/** Rows of CI Runs per "Show more". */
export const RUNS_PAGE = 50;
