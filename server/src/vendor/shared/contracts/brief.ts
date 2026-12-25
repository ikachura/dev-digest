import { z } from 'zod';
import { ContextSkipReason } from './project-context.js';

/**
 * What the PR page shows about a pull request: Intent, Blast radius, PR History,
 * Smart Diff, and the PR Brief with its Risks.
 */

// ---- Intent ----
/** Whether the intent is backed by an author-written source or guessed from the code. */
export const IntentBasis = z.enum(['stated', 'inferred']);
export type IntentBasis = z.infer<typeof IntentBasis>;

export const IntentConfidence = z.enum(['high', 'medium', 'low']);
export type IntentConfidence = z.infer<typeof IntentConfidence>;

export const IntentRiskKind = z.enum([
  'auth',
  'data',
  'dependency',
  'performance',
  'security',
  'api',
  'config',
  'other',
]);
export type IntentRiskKind = z.infer<typeof IntentRiskKind>;

export const IntentRiskArea = z.object({
  label: z.string(),
  kind: IntentRiskKind,
});
export type IntentRiskArea = z.infer<typeof IntentRiskArea>;

export const IntentSourceKind = z.enum([
  'title',
  'description',
  'branch',
  'commits',
  'files',
  'issue',
  'repo_doc',
  'external_doc',
]);
export type IntentSourceKind = z.infer<typeof IntentSourceKind>;

export const IntentSourceStatus = z.enum(['used', 'truncated', 'not_found', 'not_fetched', 'error']);
export type IntentSourceStatus = z.infer<typeof IntentSourceStatus>;

/** Where a source's text came from (GitHub API, PR patch, local clone, HTTP fetch, DB). */
export const IntentSourceVia = z.enum(['github', 'patch', 'clone', 'http', 'db']);
export type IntentSourceVia = z.infer<typeof IntentSourceVia>;

/** One input the intent was derived from. `ref` never carries a URL query string. */
export const IntentSource = z.object({
  kind: IntentSourceKind,
  ref: z.string(),
  status: IntentSourceStatus,
  chars: z.number().int(),
  via: IntentSourceVia.nullish(),
  note: z.string().nullish(),
});
export type IntentSource = z.infer<typeof IntentSource>;

export const Intent = z.object({
  intent: z.string(),
  in_scope: z.array(z.string()),
  out_of_scope: z.array(z.string()),
  /** M3 fields — nullish so legacy rows without them still parse. */
  basis: IntentBasis.nullish(),
  confidence: IntentConfidence.nullish(),
  risk_areas: z.array(IntentRiskArea).nullish(),
  unexplained_files: z.array(z.string()).nullish(),
  sources: z.array(IntentSource).nullish(),
});
export type Intent = z.infer<typeof Intent>;

// ---- Blast radius ----
export const ChangedSymbol = z.object({
  name: z.string(),
  file: z.string(),
  kind: z.string(),
});
export type ChangedSymbol = z.infer<typeof ChangedSymbol>;

export const BlastCaller = z.object({
  name: z.string(),
  file: z.string(),
  line: z.number().int(),
});
export type BlastCaller = z.infer<typeof BlastCaller>;

export const DownstreamImpact = z.object({
  symbol: z.string(),
  callers: z.array(BlastCaller),
  endpoints_affected: z.array(z.string()),
  crons_affected: z.array(z.string()),
  /** Callers before the per-symbol cap; `callers` holds only the top ones. */
  callers_total: z.number().int().nullish(),
});
export type DownstreamImpact = z.infer<typeof DownstreamImpact>;

/** Why the impact map is incomplete (`index_partial`) or unknown (the rest). */
export const BlastIndexReason = z.enum([
  'flag_off',
  'index_failed',
  'index_partial',
  'repo_too_large',
  'no_data',
]);
export type BlastIndexReason = z.infer<typeof BlastIndexReason>;

/** Endpoints and crons declared in one caller file. */
export const BlastFileFacts = z.object({
  file: z.string(),
  endpoints: z.array(z.string()),
  crons: z.array(z.string()),
});
export type BlastFileFacts = z.infer<typeof BlastFileFacts>;

export const BlastTotals = z.object({
  symbols: z.number().int(),
  callers: z.number().int(),
  endpoints: z.number().int(),
  crons: z.number().int(),
});
export type BlastTotals = z.infer<typeof BlastTotals>;

export const BlastRadius = z.object({
  changed_symbols: z.array(ChangedSymbol),
  downstream: z.array(DownstreamImpact),
  summary: z.string(),
  /** M4 fields — nullish so older payloads without them still parse. */
  changed_files: z.number().int().nullish(),
  /** `null` = the impact is unknown (no index or no files), never "no impact". */
  totals: BlastTotals.nullish(),
  /** Cleaned facts of the caller files (edges caller → endpoint/cron). */
  file_facts: z.array(BlastFileFacts).nullish(),
  degraded: z.boolean().nullish(),
  reason: BlastIndexReason.nullish(),
  /** Commit of the default branch the caller lines belong to (not the PR head). */
  indexed_sha: z.string().nullish(),
});
export type BlastRadius = z.infer<typeof BlastRadius>;

// ---- Risks ----
export const RiskSeverity = z.enum(['high', 'medium', 'low']);
export type RiskSeverity = z.infer<typeof RiskSeverity>;

export const Risk = z.object({
  kind: IntentRiskKind,
  title: z.string(),
  explanation: z.string(),
  severity: RiskSeverity,
  /** Files of the PR or of its blast radius map, without lines. */
  file_refs: z.array(z.string()).min(1).max(3),
});
export type Risk = z.infer<typeof Risk>;

export const Risks = z.object({
  risks: z.array(Risk),
});
export type Risks = z.infer<typeof Risks>;

// ---- PR History ----
export const PrHistoryItem = z.object({
  pr_number: z.number().int(),
  title: z.string(),
  merged_at: z.string(),
  author: z.string(),
  files_overlap: z.array(z.string()),
  notes: z.string(),
});
export type PrHistoryItem = z.infer<typeof PrHistoryItem>;

/** Why the history could not be read; `history` is then empty and means "unknown". */
export const PrHistoryUnavailable = z.enum(['no_token', 'github_error']);
export type PrHistoryUnavailable = z.infer<typeof PrHistoryUnavailable>;

export const PrHistory = z.object({
  history: z.array(PrHistoryItem),
  /** Earlier merged pull requests that were compared; 0 with `truncated` means none could be. */
  checked: z.number().int().nullish(),
  /** Older pull requests or some of their files were not read, so matches may be missing. */
  truncated: z.boolean().nullish(),
  unavailable: PrHistoryUnavailable.nullish(),
});
export type PrHistory = z.infer<typeof PrHistory>;

// ---- Smart Diff ----
export const SmartDiffRole = z.enum(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
export type SmartDiffRole = z.infer<typeof SmartDiffRole>;

export const SmartDiffFile = z.object({
  path: z.string(),
  pseudocode_summary: z.string().nullish(),
  additions: z.number().int(),
  deletions: z.number().int(),
  finding_lines: z.array(z.number().int()),
});
export type SmartDiffFile = z.infer<typeof SmartDiffFile>;

export const SmartDiffGroup = z.object({
  role: SmartDiffRole,
  files: z.array(SmartDiffFile),
});
export type SmartDiffGroup = z.infer<typeof SmartDiffGroup>;

export const ProposedSplit = z.object({
  name: z.string(),
  files: z.array(z.string()),
});
export type ProposedSplit = z.infer<typeof ProposedSplit>;

export const SmartDiff = z.object({
  groups: z.array(SmartDiffGroup),
  split_suggestion: z.object({
    too_big: z.boolean(),
    total_lines: z.number().int(),
    proposed_splits: z.array(ProposedSplit),
  }),
});
export type SmartDiff = z.infer<typeof SmartDiff>;

// ---- PR Brief (pr_brief.json, SPEC-03) ----
/** A place to read first. `map` = a caller in the default branch, not a file of the PR. */
export const BriefFocusItem = z.object({
  file: z.string(),
  line: z.number().int().positive(),
  reason: z.string(),
  source: z.enum(['pr', 'map']),
});
export type BriefFocusItem = z.infer<typeof BriefFocusItem>;

/** Parts of the model's input that can be cut to fit the token budget, in the order of room. */
export const BriefPart = z.enum(['files', 'callers', 'description', 'issues', 'documents']);
export type BriefPart = z.infer<typeof BriefPart>;

/** One case of data the brief was made without. */
export const BriefMissing = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('no_intent') }),
  z.object({ kind: z.literal('old_intent') }),
  z.object({ kind: z.literal('no_index'), reason: BlastIndexReason }),
  z.object({ kind: z.literal('partial_index') }),
  z.object({
    kind: z.literal('issue'),
    ref: z.string(),
    reason: z.enum(['not_found', 'no_token', 'failed']),
  }),
  z.object({ kind: z.literal('document'), path: z.string(), reason: ContextSkipReason }),
  z.object({ kind: z.literal('files'), stored: z.number().int(), total: z.number().int() }),
  z.object({
    kind: z.enum(['cut', 'left_out']),
    part: BriefPart,
    /** Which issues or documents; empty for the other parts. */
    refs: z.array(z.string()),
  }),
]);
export type BriefMissing = z.infer<typeof BriefMissing>;

export const PrBrief = z.object({
  /** The PR's stored head commit when the generation started. */
  commit: z.string(),
  /** Commit of the default branch that the lines of `map` files belong to. */
  indexed_sha: z.string().nullable(),
  summary: z.string().min(1),
  risks: z.array(Risk).max(5),
  review_focus: z.array(BriefFocusItem).max(5),
  /** The list is empty because no file or line of the model's items could be confirmed. */
  left_out: z.object({ risks: z.boolean(), review_focus: z.boolean() }),
  missing: z.array(BriefMissing),
});
export type PrBrief = z.infer<typeof PrBrief>;

export const PrBriefFailure = z.enum([
  'no_files',
  'no_api_key',
  'model_timeout',
  'model_failed',
  'invalid_answer',
  'save_failed',
  'internal',
]);
export type PrBriefFailure = z.infer<typeof PrBriefFailure>;

/** Response of `GET` and `POST /pulls/:id/brief`. A failed generation is not an HTTP error. */
export const PrBriefState = z.object({
  /** The saved brief; a failed generation leaves the earlier one. */
  brief: PrBrief.nullable(),
  /** The brief was made for another commit than the PR's stored head. */
  outdated: z.boolean(),
  /** Why this generation failed; always null in the answer of `GET`. */
  failure: PrBriefFailure.nullable(),
});
export type PrBriefState = z.infer<typeof PrBriefState>;
