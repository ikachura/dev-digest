import type { ContextSkipReason } from '@devdigest/shared';

/** The part of the token counter this module needs. */
export interface TokenCounter {
  count(text: string): number;
}

/** What documents can be attached to. */
export interface DocumentOwner {
  kind: 'agent' | 'skill';
  id: string;
}

export interface SkillRef {
  id: string;
  name: string;
}

export interface ContextRepo {
  id: string;
  owner: string;
  name: string;
  clonePath: string | null;
}

/** A document file of the clone. Its text has not been read. */
export interface FoundDocument {
  /** Repository-relative, forward slashes. */
  path: string;
  /** The nearest search folder. */
  type: string;
  size: number;
  mtimeMs: number;
}

/** A document sent to the reviewer. */
export interface ReviewDocument {
  path: string;
  /** As sent: a cut text ends with the `[truncated]` mark. */
  text: string;
  tokens: number;
  cut: boolean;
}

/** The attached documents of one review run. */
export interface ReviewDocuments {
  /** Distinct attached and inherited paths, skipped ones included. */
  attachedCount: number;
  /** In prompt order. */
  docs: ReviewDocument[];
  skipped: { path: string; reason: ContextSkipReason }[];
  /** Tokens of `docs`, as sent. */
  totalTokens: number;
  /** Lines for the run log: paths, sizes and reasons, never document text. */
  logLines: string[];
}
