/** Project context rules (specs/SPEC-01-project-context-folder.md). */

/** Attached document text allowed in one prompt, in tokens, `[truncated]` marks included. */
export const CONTEXT_TOKEN_LIMIT = 20_000;

/** Ends a document that was cut to fit the limit. */
export const TRUNCATED_MARK = '\n[truncated]';

/** A larger document is listed, but never read or attached. */
export const MAX_DOCUMENT_BYTES = 256 * 1024;

/** Documents in one list; the rest is only counted. */
export const MAX_LISTED_DOCUMENTS = 500;

/** Documents read from the clone at the same time. */
export const READ_CONCURRENCY = 16;

/** Suspicious lines returned for one document. */
export const MAX_DOCUMENT_FLAGS = 50;

/** Includes the wait behind a running index job of the same repository. */
export const REFRESH_TIMEOUT_MS = 120_000;

/** Every refresh is a git fetch from GitHub. */
export const REFRESH_RATE_LIMIT = { max: 10, timeWindow: '1 minute' } as const;

export const ContextErrorCode = {
  noClone: 'context_no_clone',
  refreshFailed: 'context_refresh_failed',
  unreadable: 'document_unreadable',
  notAttachable: 'document_not_attachable',
} as const;
