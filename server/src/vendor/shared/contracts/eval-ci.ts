import { z } from 'zod';
import { Verdict, Finding } from './findings.js';
import { EvalRun, EvalOwnerKind, Conformance, Provider, CiFailOn } from './knowledge.js';

/**
 * A4 — Eval / CI / Compose / Conformance API contracts (L06).
 *
 * These EXTEND the barrel; they do not modify existing contract files. The base
 * `EvalRun`, `EvalCase`, `EvalOwnerKind`, `Conformance` live in `knowledge.ts`;
 * here we add the *API-facing* request/response shapes (records persisted in
 * `eval_runs`, `composed_reviews`, `ci_installations`, `ci_runs`,
 * `conformance_checks`) plus the eval-dashboard aggregate.
 */

// ===========================================================================
// Eval — case input + persisted run record + dashboard
// ===========================================================================

/** Create/update payload for an eval case (id + owner resolved by the route). */
export const EvalCaseInput = z.object({
  owner_kind: EvalOwnerKind,
  owner_id: z.string(),
  name: z.string().min(1),
  input_diff: z.string().default(''),
  input_files: z.unknown().nullish(),
  input_meta: z.unknown().nullish(),
  expected_output: z.unknown(),
  notes: z.string().nullish(),
});
export type EvalCaseInput = z.infer<typeof EvalCaseInput>;

/** A persisted eval run row (one execution of a case), returned by the API. */
export const EvalRunRecord = z.object({
  id: z.string(),
  case_id: z.string(),
  case_name: z.string().nullish(),
  ran_at: z.string(),
  actual_output: z.unknown(),
  pass: z.boolean().nullable(),
  recall: z.number().nullable(),
  precision: z.number().nullable(),
  citation_accuracy: z.number().nullable(),
  duration_ms: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
});
export type EvalRunRecord = z.infer<typeof EvalRunRecord>;

/** Result of running a single case: the metrics (EvalRun) + the persisted row id. */
export const EvalRunResult = z.object({
  run_id: z.string(),
  case_id: z.string(),
  result: EvalRun,
});
export type EvalRunResult = z.infer<typeof EvalRunResult>;

/** One point on the dashboard trend (per run, chronological). */
export const EvalTrendPoint = z.object({
  ran_at: z.string(),
  recall: z.number(),
  precision: z.number(),
  citation_accuracy: z.number(),
  pass_rate: z.number(),
  cost_usd: z.number().nullable(),
});
export type EvalTrendPoint = z.infer<typeof EvalTrendPoint>;

/** Aggregate dashboard for an owner (agent/skill) or the whole workspace. */
export const EvalDashboard = z.object({
  owner_kind: EvalOwnerKind.nullable(),
  owner_id: z.string().nullable(),
  cases_total: z.number().int(),
  current: z.object({
    recall: z.number(),
    precision: z.number(),
    citation_accuracy: z.number(),
    traces_passed: z.number().int(),
    traces_total: z.number().int(),
    cost_usd: z.number().nullable(),
  }),
  delta: z.object({
    recall: z.number(),
    precision: z.number(),
    citation_accuracy: z.number(),
  }),
  trend: z.array(EvalTrendPoint),
  recent_runs: z.array(EvalRunRecord),
  alert: z.string().nullable(),
});
export type EvalDashboard = z.infer<typeof EvalDashboard>;

// ===========================================================================
// Compose Review
// ===========================================================================

export const ComposeReviewInput = z.object({
  /** Finding ids to fold into the draft (optional — body may be hand-written). */
  finding_ids: z.array(z.string()).default([]),
  /** Editable markdown body. If omitted, the server composes one from findings. */
  body: z.string().nullish(),
  verdict: Verdict.default('comment'),
  /** When true, attach selected findings as inline comments (path+line+body). */
  inline_comments: z.boolean().default(false),
});
export type ComposeReviewInput = z.infer<typeof ComposeReviewInput>;
/** Caller-facing input type — `.default()` fields stay optional (web hooks). */
export type ComposeReviewInputBody = z.input<typeof ComposeReviewInput>;

/** A persisted composed review (mirrors the `composed_reviews` row). */
export const ComposedReview = z.object({
  id: z.string(),
  pr_id: z.string(),
  body: z.string(),
  verdict: Verdict.nullable(),
  posted_at: z.string().nullable(),
  github_review_id: z.string().nullable(),
});
export type ComposedReview = z.infer<typeof ComposedReview>;

/** A preview (no GitHub side-effect) of what would be posted. */
export const ComposeReviewPreview = z.object({
  body: z.string(),
  verdict: Verdict,
  inline_comments: z.array(
    z.object({ path: z.string(), line: z.number().int(), body: z.string() }),
  ),
});
export type ComposeReviewPreview = z.infer<typeof ComposeReviewPreview>;

// ===========================================================================
// Export-to-CI + CI Runs
// ===========================================================================

export const CiTarget = z.enum(['gha', 'circle', 'jenkins', 'cli']);
export type CiTarget = z.infer<typeof CiTarget>;

/** `pull_request` activity types that may start a review. */
export const CiTrigger = z.enum(['opened', 'synchronize', 'reopened']);
export type CiTrigger = z.infer<typeof CiTrigger>;

/** How the runner posts a review; `none` = exit code only. */
export const CiPostAs = z.enum(['github_review', 'pr_comment', 'none']);
export type CiPostAs = z.infer<typeof CiPostAs>;

/** Largest number a Postgres `integer` column holds. */
const PG_INT_MAX = 2 ** 31 - 1;

/** One generated file in the CI bundle (path + editable contents). */
export const CiFile = z.object({
  path: z.string(),
  contents: z.string(),
  editable: z.boolean().default(true),
});
export type CiFile = z.infer<typeof CiFile>;

/**
 * AgentManifest — the agent contract shared by the studio and the CI runner.
 *
 * The studio (`modules/ci/manifest.domain.ts`) WRITES this shape to
 * `.devdigest/agents/<slug>.yaml`; the agent-runner READS it. Keeping one Zod
 * schema for both ends guarantees the formats never drift. `skills` are slugs
 * resolved to `.devdigest/skills/<slug>.md`.
 */
export const AgentManifest = z.object({
  /** The agent in the studio and its version at the time of the export. */
  id: z.string().uuid(),
  version: z.number().int().min(1).max(PG_INT_MAX),
  name: z.string().min(1),
  provider: Provider.default('openrouter'),
  model: z.string().min(1),
  system_prompt: z.string(),
  // Tolerate both a missing key and an explicit `null` (YAML `skills:` with no
  // value parses to null, which `.default([])` does NOT catch) — normalize both
  // to an empty array so manifests without skills validate cleanly.
  skills: z
    .array(z.string())
    .nullish()
    .transform((v) => v ?? []),
  strategy: z.enum(['auto', 'single-pass', 'map-reduce']).default('auto'),
  // CI gate policy (see CiFailOn) — when the posted review should BLOCK
  // (REQUEST_CHANGES + fail the check) vs just comment. Default: block on critical.
  ci_fail_on: CiFailOn.default('critical'),
});
export type AgentManifest = z.infer<typeof AgentManifest>;
/** Caller-facing input type — `.default()` fields stay optional. */
export type AgentManifestInput = z.input<typeof AgentManifest>;

/** Size limit (UTF-8 bytes) of a workflow edited by hand. */
export const CI_WORKFLOW_MAX_BYTES = 64 * 1024;

/** Request body for `POST /agents/:id/export-ci`. */
export const CiExportInput = z.object({
  repo: z.string().min(1), // "owner/name"
  /** Only GitHub Actions has a generator. */
  target: CiTarget.extract(['gha']).default('gha'),
  /** "open_pr" opens a PR with the files; "files" returns them as a zip. */
  action: z.enum(['open_pr', 'files']),
  post_as: CiPostAs,
  triggers: z
    .array(CiTrigger)
    .min(1)
    .refine((t) => new Set(t).size === t.length, 'Triggers must be unique'),
  /** `CiExportPreview.fingerprint` of the preview the user has seen. */
  fingerprint: z.string().min(1),
  /** The workflow edited by hand; null = the generated one. */
  workflow: z
    .string()
    .refine(
      (w) => new TextEncoder().encode(w).length <= CI_WORKFLOW_MAX_BYTES,
      'The workflow is larger than 64 KB',
    )
    .nullable(),
});
export type CiExportInput = z.infer<typeof CiExportInput>;
/** Caller-facing input type — `.default()` fields stay optional (web hooks). */
export type CiExportInputBody = z.input<typeof CiExportInput>;

/** Response of `GET /agents/:id/ci-export`. */
export const CiExportPreview = z.object({
  files: z.array(CiFile),
  /** Listed by name and size (bytes) only; null = not built. */
  runner: z.object({ path: z.string(), size: z.number().int() }).nullable(),
  build_command: z.string(),
  fingerprint: z.string(),
  /** Name of the other agent this export would replace in the repository. */
  replaces: z.string().nullable(),
});
export type CiExportPreview = z.infer<typeof CiExportPreview>;

/** Response of `POST /agents/:id/export-ci`. */
export const CiExportResult = z.object({
  status: z.enum(['pr', 'zip', 'up_to_date']),
  pr_url: z.string().nullable(),
  zip: z.object({ name: z.string(), base64: z.string() }).nullable(),
});
export type CiExportResult = z.infer<typeof CiExportResult>;

/** Response of `GET /agents/:id/ci-secret`: does the repository have the API key? */
export const CiSecretStatus = z.object({
  status: z.enum(['ready', 'not_set', 'cant_check']),
});
export type CiSecretStatus = z.infer<typeof CiSecretStatus>;

export const CiRunStatus = z.enum(['succeeded', 'failed', 'no_findings', 'running', 'rejected']);
export type CiRunStatus = z.infer<typeof CiRunStatus>;

/** The failed check of a rejected run; `expired` = the result was gone before it was read. */
export const CiRunReason = z.enum([
  'invalid',
  'repository',
  'commit',
  'run',
  'workflow',
  'pull_request',
  'agent',
  'expired',
]);
export type CiRunReason = z.infer<typeof CiRunReason>;

/** One GitHub Actions run (mirrors `ci_runs`). Null = unknown, never 0. */
export const CiRun = z.object({
  id: z.string(),
  repo: z.string(),
  pr_number: z.number().int().nullable(),
  agent_id: z.string().nullable(),
  agent: z.string().nullable(),
  ran_at: z.string().nullable(),
  status: CiRunStatus,
  reason: CiRunReason.nullable(),
  verdict: Verdict.nullable(),
  findings_count: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
  cost_estimated: z.boolean(),
  duration_ms: z.number().int().nullable(),
  run_url: z.string(),
});
export type CiRun = z.infer<typeof CiRun>;

/** An export of one agent to one repository (mirrors `ci_installations`). */
export const CiInstallation = z.object({
  id: z.string(),
  agent_id: z.string(),
  repo: z.string(),
  target_type: CiTarget,
  /** Time of the last export. */
  installed_at: z.string(),
  agent_version: z.number().int(),
  last_accepted_version: z.number().int().nullable(),
  triggers: z.array(CiTrigger),
  post_as: CiPostAs,
  pr_url: z.string().nullable(),
  update_available: z.boolean(),
  /** Name of the agent that replaced this one in the repository. */
  replaced_by: z.string().nullable(),
  /** Has an accepted result and is not replaced. */
  active: z.boolean(),
  last_run: CiRun.pick({ status: true, ran_at: true, run_url: true }).nullable(),
});
export type CiInstallation = z.infer<typeof CiInstallation>;

/** Response of `GET /ci-runs`. */
export const CiRunsView = z.object({
  /** Newest first. */
  runs: z.array(CiRun),
  has_more: z.boolean(),
  installations_total: z.number().int(),
  /** Filled only when the request names an agent. */
  installations: z.array(CiInstallation).nullable(),
  /** Repositories that could not be read from GitHub; their saved runs are still listed. */
  read_failures: z.array(z.object({ repo: z.string(), message: z.string() })),
});
export type CiRunsView = z.infer<typeof CiRunsView>;

const artifactCount = z.number().int().min(0).max(PG_INT_MAX);
const artifactNumber = z.number().int().min(1).max(PG_INT_MAX);
const artifactId = z.number().int().positive().safe();
/** No control characters or lone surrogates: Postgres `jsonb` refuses some of them. */
const artifactText = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[^\p{Cc}\p{Cs}]*$/u, 'Control characters are not allowed');

/**
 * `devdigest-result.json`, uploaded by the CI job. Anyone who can change the workflow
 * can write it, so it is strict: numbers and versions only, no free text of the review.
 */
export const CiResultArtifact = z
  .object({
    repository_id: artifactId,
    pr_number: artifactNumber,
    commit_sha: z.string().regex(/^[0-9a-f]{40}$/),
    run_id: artifactId,
    run_attempt: artifactNumber,
    agent_id: z.string().uuid(),
    agent: artifactText,
    agent_version: artifactNumber,
    provider: artifactText,
    model: artifactText,
    runner_version: artifactText,
    node_version: artifactText,
    verdict: Verdict,
    findings_count: artifactCount,
    critical: artifactCount,
    warning: artifactCount,
    suggestion: artifactCount,
    /** Findings at or above the agent's Fail CI on. */
    blockers: artifactCount,
    grounding: artifactText,
    tokens_in: artifactCount,
    tokens_out: artifactCount,
    cost_usd: z.number().finite().min(0).nullable(),
    cost_estimated: z.boolean(),
    duration_ms: artifactCount,
  })
  .strict();
export type CiResultArtifact = z.infer<typeof CiResultArtifact>;

// ===========================================================================
// Conformance (PRD ↔ PR) — API record (the analysis shape is `Conformance`)
// ===========================================================================

/** Request body for `POST /pulls/:id/conformance`. */
export const ConformanceInput = z.object({
  /** Spec path/id to compare against; if omitted, the first available spec. */
  spec: z.string().nullish(),
  provider: z.enum(['openai', 'anthropic', 'openrouter']).nullish(),
  model: z.string().nullish(),
});
export type ConformanceInput = z.infer<typeof ConformanceInput>;

/** A persisted conformance check (mirrors `conformance_checks` + the report). */
export const ConformanceReport = z.object({
  id: z.string(),
  pr_id: z.string(),
  report: Conformance,
});
export type ConformanceReport = z.infer<typeof ConformanceReport>;

// ===========================================================================
// Hooks (Secret-Leak + Phantom-API detectors) — emit grounding-exempt findings
// ===========================================================================

export const HookKind = z.enum(['secret_leak', 'phantom']);
export type HookKind = z.infer<typeof HookKind>;

/** Result of running the built-in detectors over a PR. */
export const HookScanResult = z.object({
  pr_id: z.string(),
  review_id: z.string().nullable(),
  findings: z.array(Finding),
});
export type HookScanResult = z.infer<typeof HookScanResult>;
