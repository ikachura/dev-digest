import { z } from 'zod';

/**
 * PR Brief building blocks: Intent, Blast radius, Risks, PR History,
 * Smart Diff. Composed into PrBrief.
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
  /** M3 fields — nullish so legacy rows / PrBrief payloads without them still parse. */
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
  /** M4 fields — nullish so legacy PrBrief payloads without them still parse. */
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
  kind: z.string(),
  title: z.string(),
  explanation: z.string(),
  severity: RiskSeverity,
  file_refs: z.array(z.string()),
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

// ---- Composed PR Brief (pr_brief.json) ----
export const PrBrief = z.object({
  intent: Intent,
  blast: BlastRadius,
  risks: Risks,
  history: PrHistory,
});
export type PrBrief = z.infer<typeof PrBrief>;
