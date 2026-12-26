import { z } from 'zod';
import { Finding, Verdict } from './findings.js';
import { Intent, SmartDiff } from './brief.js';

/**
 * A2 — Review-Core API surface contracts. These extend the core
 * Review/Finding/Intent/SmartDiff contracts with the persisted/transport shapes
 * the reviewer endpoints return. A2 owns this file; the barrel re-exports it.
 *
 * Distinct from `Finding` (the raw LLM-output unit): `FindingRecord` adds the
 * persisted row identity + action timestamps so the UI can render accept/dismiss
 * state and the `review_id` it belongs to.
 */

export const FindingRecord = Finding.extend({
  review_id: z.string(),
  accepted_at: z.string().nullable(),
  dismissed_at: z.string().nullable(),
});
export type FindingRecord = z.infer<typeof FindingRecord>;

/** A persisted review with its kept findings + grounding summary. */
export const ReviewRecord = z.object({
  id: z.string(),
  pr_id: z.string(),
  agent_id: z.string().nullable(),
  run_id: z.string().nullable(),
  agent_name: z.string().nullish(),
  kind: z.enum(['summary', 'review']),
  verdict: Verdict.nullable(),
  summary: z.string().nullable(),
  score: z.number().int().nullable(),
  model: z.string().nullable(),
  grounding: z.string().nullish(),
  created_at: z.string(),
  findings: z.array(FindingRecord),
});
export type ReviewRecord = z.infer<typeof ReviewRecord>;

/**
 * Response of `POST /pulls/:id/review`. Each requested agent produces a run that
 * streams over SSE at `/runs/:runId/events`; clients subscribe per run. The
 * persisted reviews are also returned once the (synchronous) run completes.
 */
export const ReviewRunTarget = z.object({
  run_id: z.string(),
  agent_id: z.string(),
  agent_name: z.string(),
});
export type ReviewRunTarget = z.infer<typeof ReviewRunTarget>;

export const ReviewRunResponse = z.object({
  pr_id: z.string(),
  runs: z.array(ReviewRunTarget),
  reviews: z.array(ReviewRecord),
  /** Only for a request with `agentIds`: the parent of these runs. */
  multi_agent_run_id: z.string().optional(),
});
export type ReviewRunResponse = z.infer<typeof ReviewRunResponse>;

/**
 * Intent persisted for a PR (the Intent plus the pr_id it scopes and the
 * generation metadata). New fields are nullish: legacy rows lack them.
 */
export const PrIntentRecord = Intent.extend({
  pr_id: z.string(),
  model: z.string().nullish(),
  provider: z.string().nullish(),
  tokens_in: z.number().int().nullish(),
  tokens_out: z.number().int().nullish(),
  /** USD; null when unknown. */
  cost_usd: z.number().nullish(),
  /** True when cost_usd is an estimate (tokens × list price), not the billed amount. */
  cost_estimated: z.boolean().nullish(),
  generated_at: z.string().nullish(),
});
export type PrIntentRecord = z.infer<typeof PrIntentRecord>;

/**
 * fresh = cached and matches the PR inputs (or just computed);
 * stale = cached record served because the recompute failed;
 * missing = no record and the compute failed.
 */
export const PrIntentState = z.enum(['fresh', 'stale', 'missing']);
export type PrIntentState = z.infer<typeof PrIntentState>;

export const PrIntentErrorCode = z.enum(['no_model_key', 'llm_failed', 'pr_not_found']);
export type PrIntentErrorCode = z.infer<typeof PrIntentErrorCode>;

/**
 * Response of `GET /pulls/:id/intent` and `POST /pulls/:id/intent/regenerate`.
 * A failed compute is not an HTTP error: it comes back in `error`
 * (`code` is a `PrIntentErrorCode`).
 */
export const PrIntentResponse = z.object({
  intent: PrIntentRecord.nullable(),
  state: PrIntentState,
  error: z.object({ code: PrIntentErrorCode, message: z.string() }).nullable(),
});
export type PrIntentResponse = z.infer<typeof PrIntentResponse>;

/** Smart-diff response for a PR (the SmartDiff). */
export const SmartDiffResponse = SmartDiff;
export type SmartDiffResponse = z.infer<typeof SmartDiffResponse>;
