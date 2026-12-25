import { z } from 'zod';
import { InjectionFlag } from './knowledge.js';

/**
 * Project context (SPEC-01): repository documents attached to agents and
 * skills. Only paths are stored; the text is always read from the local clone.
 */

/** Why an attached document was not sent to the model. */
export const ContextSkipReason = z.enum([
  'not_found',
  'empty',
  'too_large',
  'unreadable',
  'no_clone',
  'over_limit',
]);
export type ContextSkipReason = z.infer<typeof ContextSkipReason>;

/** One document found in the clone. A `too_large` one cannot be attached. */
export const ContextDocument = z.object({
  /** Repository-relative path with forward slashes. */
  path: z.string(),
  /** The nearest search folder in the path: `docs/specs/a.md` → `specs`. */
  type: z.string(),
  /** Bytes. */
  size: z.number().int(),
  status: z.enum(['ok', 'too_large']),
  /** The text matched the prompt-injection tripwire. A warning only. */
  suspicious: z.boolean(),
});
export type ContextDocument = z.infer<typeof ContextDocument>;

/** The commit the local clone is on. */
export const ContextVersion = z.object({
  sha: z.string(),
  committed_at: z.string(),
});
export type ContextVersion = z.infer<typeof ContextVersion>;

export const ProjectContextList = z.object({
  repo_id: z.string(),
  has_clone: z.boolean(),
  version: ContextVersion.nullable(),
  /** Names of the search folders. */
  folders: z.array(z.string()),
  documents: z.array(ContextDocument),
  /** All documents found, including the hidden ones. */
  total: z.number().int(),
  /** Documents beyond the list limit. */
  hidden: z.number().int(),
});
export type ProjectContextList = z.infer<typeof ProjectContextList>;

export const ContextDocumentContent = z.object({
  path: z.string(),
  type: z.string(),
  size: z.number().int(),
  status: z.enum(['ok', 'too_large']),
  /** Null for a `too_large` document: its text is never read. */
  content: z.string().nullable(),
  injection_flags: z.array(InjectionFlag),
  used_by_agents: z.number().int(),
});
export type ContextDocumentContent = z.infer<typeof ContextDocumentContent>;

/** An attachment as the Context tab shows it; unknown facts are null. */
export const AttachedDocument = z.object({
  path: z.string(),
  type: z.string().nullable(),
  size: z.number().int().nullable(),
  status: z.enum(['ok', 'not_found', 'too_large']),
  tokens: z.number().int().nullable(),
  suspicious: z.boolean(),
});
export type AttachedDocument = z.infer<typeof AttachedDocument>;

/** A document an agent gets from one of its skills. */
export const InheritedDocument = AttachedDocument.extend({
  via_skill: z.object({ id: z.string(), name: z.string() }),
});
export type InheritedDocument = z.infer<typeof InheritedDocument>;

export const DocumentAttachments = z.object({
  repo_id: z.string(),
  attached: z.array(AttachedDocument),
  /** Always empty for a skill. */
  inherited: z.array(InheritedDocument),
  total_tokens: z.number().int(),
  token_limit: z.number().int(),
  /** Documents that a review would cut or leave out because of the limit. */
  over_limit: z.array(z.object({ path: z.string(), outcome: z.enum(['cut', 'skipped']) })),
});
export type DocumentAttachments = z.infer<typeof DocumentAttachments>;

/** The full ordered list of attached paths; it replaces the stored one. */
export const SetDocumentsBody = z.object({
  repo_id: z.string().uuid(),
  paths: z
    .array(z.string().min(1).max(1024))
    .max(500)
    .refine((paths) => new Set(paths).size === paths.length, 'Paths must be unique'),
});
export type SetDocumentsBody = z.infer<typeof SetDocumentsBody>;

/** What one run did with its project documents (stored in the run trace). */
export const RunContextDocuments = z.object({
  /** In prompt order; `ref` is a path or the reference of a PR-linked source. */
  read: z.array(z.object({ ref: z.string(), tokens: z.number().int(), cut: z.boolean() })),
  skipped: z.array(z.object({ path: z.string(), reason: ContextSkipReason })),
});
export type RunContextDocuments = z.infer<typeof RunContextDocuments>;
