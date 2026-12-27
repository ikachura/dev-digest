import { z } from 'zod';
import { Verdict, Finding } from './findings.js';
import {
  EvalRun,
  EvalCase,
  EvalCaseMeta,
  EvalExpectation,
  Conformance,
  Provider,
  ReviewStrategy,
  CiFailOn,
} from './knowledge.js';
import { MetricsPeriod } from './observability.js';

/**
 * A4 — Eval / CI / Compose / Conformance API contracts (L06).
 *
 * These EXTEND the barrel; they do not modify existing contract files. The base
 * `EvalRun`, `EvalCase`, `EvalExpectation`, `Conformance` live in `knowledge.ts`;
 * here we add the *API-facing* request/response shapes (records persisted in
 * `eval_runs`, `eval_run_results`, `composed_reviews`, `ci_installations`, `ci_runs`,
 * `conformance_checks`) plus the eval-dashboard aggregate.
 */

// ===========================================================================
// Eval — cases, runs with their snapshot, and the views made from them (SPEC-11)
// ===========================================================================

/**
 * Create/update payload of a case; the agent comes from the route. The limits of AC-14 are
 * not in this schema: `checkEvalCase` (eval-rules.ts) names each problem by a code.
 */
export const EvalCaseInput = z.object({
  name: z.string(),
  input_diff: z.string(),
  input_meta: EvalCaseMeta,
  expected_output: z.array(EvalExpectation),
  notes: z.string().nullish(),
  /** The finding the case was made from. */
  finding_id: z.string().uuid().nullish(),
});
export type EvalCaseInput = z.infer<typeof EvalCaseInput>;

/** A case prefilled from a finding; nothing is stored before the user saves it. */
export const EvalCaseDraft = EvalCaseInput.extend({
  finding_id: z.string(),
  /** The case that this finding already has. */
  case_id: z.string().nullable(),
  /** Null when the agent of the finding no longer exists. */
  agent_id: z.string().nullable(),
  decision: z.enum(['accepted', 'dismissed']),
  /** The file of the finding has no stored diff. */
  diff_missing: z.boolean(),
});
export type EvalCaseDraft = z.infer<typeof EvalCaseDraft>;

export const EvalRunStatus = z.enum(['running', 'done', 'partial', 'failed', 'cancelled']);
export type EvalRunStatus = z.infer<typeof EvalRunStatus>;

/** Why a run did not end as `done`. */
export const EvalRunReason = z.enum([
  'cost_limit',
  'failures_in_a_row',
  'trials_failed',
  'cancelled',
  'server_restarted',
  'internal_error',
]);
export type EvalRunReason = z.infer<typeof EvalRunReason>;

/** What the agent was at the launch: everything of it that is sent to the model. */
export const EvalConfig = z.object({
  provider: Provider,
  model: z.string(),
  strategy: ReviewStrategy,
  system_prompt: z.string(),
  /** In the order they are sent. */
  skills: z.array(z.object({ id: z.string(), name: z.string(), text: z.string() })),
});
export type EvalConfig = z.infer<typeof EvalConfig>;

/** A case as it was at the launch. */
export const EvalCaseSnapshot = z.object({
  case_id: z.string(),
  /** Same key = same diff, PR title, description and scored part of the expectations. */
  content_key: z.string(),
  name: z.string(),
  input_diff: z.string(),
  input_meta: EvalCaseMeta,
  expected_output: z.array(EvalExpectation),
});
export type EvalCaseSnapshot = z.infer<typeof EvalCaseSnapshot>;

/** Result of a case in one run; `incomplete` = a trial failed or did not run. */
export const EvalCaseOutcome = z.enum(['passed', 'failed', 'incomplete']);
export type EvalCaseOutcome = z.infer<typeof EvalCaseOutcome>;

/** Score of a `done` or `partial` run, saved in `eval_runs.score`. */
export const EvalScore = EvalRun.extend({
  cases: z.array(
    z.object({
      case_id: z.string(),
      content_key: z.string(),
      name: z.string(),
      state: EvalCaseOutcome,
      passed_trials: z.number().int(),
    }),
  ),
});
export type EvalScore = z.infer<typeof EvalScore>;

/** One launch of an agent on all its cases (`full`) or on one case (`case`). */
export const EvalRunRecord = z.object({
  id: z.string(),
  agent_id: z.string(),
  agent_name: z.string(),
  kind: z.enum(['full', 'case']),
  status: EvalRunStatus,
  reason: EvalRunReason.nullable(),
  error: z.string().nullable(),
  ran_at: z.string(),
  duration_ms: z.number().int().nullable(),
  provider: Provider,
  model: z.string(),
  agent_version: z.number().int(),
  /** Null for a case run. */
  dataset_version: z.number().int().nullable(),
  scoring_version: z.number().int(),
  /** Trials per case. */
  trials: z.number().int(),
  trials_total: z.number().int(),
  trials_finished: z.number().int(),
  trials_failed: z.number().int(),
  dropped_citations: z.number().int(),
  /** Sum of the known costs; null when none is known. */
  cost_usd: z.number().nullable(),
  cost_estimated: z.boolean(),
  trials_without_cost: z.number().int(),
  /** Null unless the run is `done` or `partial`. */
  score: EvalRun.nullable(),
});
export type EvalRunRecord = z.infer<typeof EvalRunRecord>;

/** The agent as it is now, for the eval pages. */
export const EvalAgent = z.object({
  id: z.string(),
  name: z.string(),
  provider: Provider,
  model: z.string(),
  /** Prompt version. */
  version: z.number().int(),
  enabled: z.boolean(),
});
export type EvalAgent = z.infer<typeof EvalAgent>;

export const EvalCaseState = z.enum([...EvalCaseOutcome.options, 'never_run']);
export type EvalCaseState = z.infer<typeof EvalCaseState>;

/** A case in the list of its agent, with its last result. */
export const EvalCaseSummary = z.object({
  id: z.string(),
  name: z.string(),
  severity: EvalExpectation.shape.severity.unwrap().nullable(),
  category: EvalExpectation.shape.category.unwrap().nullable(),
  /** Number of `must_find` expectations. */
  expected: z.number().int(),
  /** The case has no expectations. */
  is_empty: z.boolean(),
  /** Kept findings of a trial: lowest and highest over the trials. */
  got: z.tuple([z.number().int(), z.number().int()]).nullable(),
  state: EvalCaseState,
  /** The content was changed after the last result. */
  changed: z.boolean(),
  last_run_id: z.string().nullable(),
});
export type EvalCaseSummary = z.infer<typeof EvalCaseSummary>;

export const EvalEstimate = z.object({
  /** Null = no estimate. */
  avg_trial_cost_usd: z.number().nullable(),
  /** Made from costs that are estimates themselves. */
  estimated: z.boolean(),
});
export type EvalEstimate = z.infer<typeof EvalEstimate>;

/** One `done` run on the trend chart (lists: oldest first). */
export const EvalTrendPoint = z.object({
  run_id: z.string(),
  ran_at: z.string(),
  recall: z.number().nullable(),
  precision: z.number().nullable(),
  citation_accuracy: z.number().nullable(),
  model: z.string(),
  agent_version: z.number().int(),
  dataset_version: z.number().int(),
  cost_usd: z.number().nullable(),
  cost_estimated: z.boolean(),
  trials: z.number().int(),
  /** Why this point cannot be compared with the one before it. */
  break_before: z.enum(['dataset', 'scoring']).nullable(),
});
export type EvalTrendPoint = z.infer<typeof EvalTrendPoint>;

export const EvalMetric = z.enum(['recall', 'precision', 'citation_accuracy']);
export type EvalMetric = z.infer<typeof EvalMetric>;

/** Newer minus older run, as fractions (0.1 = 10 points); null = no value in one of them. */
export const EvalDelta = z.object({
  recall: z.number().nullable(),
  precision: z.number().nullable(),
  citation_accuracy: z.number().nullable(),
  cost_usd: z.number().nullable(),
});
export type EvalDelta = z.infer<typeof EvalDelta>;

/** The latest run is worse than its earlier comparable one. */
export const EvalAlert = z.object({
  /** `points` = percentage points lost, above 0 and not rounded. */
  metrics: z.array(z.object({ metric: EvalMetric, points: z.number() })),
  /** Prompt versions. */
  from_version: z.number().int(),
  to_version: z.number().int(),
  /** Names of the cases that passed before and failed now. */
  cases: z.array(z.string()),
});
export type EvalAlert = z.infer<typeof EvalAlert>;

/** Response of `GET /agents/:id/evals`. */
export const EvalAgentView = z.object({
  agent: EvalAgent,
  /** Null = all runs. */
  period: MetricsPeriod.nullable(),
  cases: z.array(EvalCaseSummary),
  cases_passed: z.number().int(),
  estimate: EvalEstimate,
  /** The full or case run in progress. */
  running: EvalRunRecord.nullable(),
  /** The agent has full runs, in the period or outside it. */
  has_runs: z.boolean(),
  /** Full runs of the period, newest first. */
  runs: z.array(EvalRunRecord),
  /** Latest `done` run of the period. */
  current: EvalRunRecord.nullable(),
  delta: EvalDelta.nullable(),
  trend: z.array(EvalTrendPoint),
  alert: EvalAlert.nullable(),
  /** The agent differs from the configuration of its latest `done` run. */
  config_changed: z.boolean(),
});
export type EvalAgentView = z.infer<typeof EvalAgentView>;

/** Why a launch is refused (AC-26); such a launch saves no run. */
export const EvalLaunchRefusal = z.enum(['no_cases', 'run_in_progress', 'no_api_key']);
export type EvalLaunchRefusal = z.infer<typeof EvalLaunchRefusal>;

/** `error.code` of the refusals of the eval routes, in the usual `ApiErrorBody`. */
export const EVAL_ERROR_CODES = {
  /** 409; `details` = `EvalRunRefusedDetails`. */
  run_refused: 'eval_run_refused',
  /** 409: the finding is neither accepted nor dismissed. */
  finding_undecided: 'finding_undecided',
  /** 409; `details.case_id` = the case that the finding already has. */
  finding_has_case: 'finding_has_case',
  /** 409: the agent has the largest number of cases. */
  case_limit: 'eval_case_limit',
  /** 422; `details.problems` = `EvalCaseProblem[]` (eval-rules.ts). */
  invalid_case: 'invalid_eval_case',
} as const;
export type EvalErrorCode = (typeof EVAL_ERROR_CODES)[keyof typeof EVAL_ERROR_CODES];

/** `error.details` of `eval_run_refused`. */
export const EvalRunRefusedDetails = z.object({ reason: EvalLaunchRefusal });
export type EvalRunRefusedDetails = z.infer<typeof EvalRunRefusedDetails>;

const evalAgentName = EvalAgent.pick({ id: true, name: true });

/** Response of `POST /eval/runs`; disabled agents are in neither list. */
export const EvalRunsStarted = z.object({
  started: z.array(z.object({ agent: evalAgentName, run_id: z.string() })),
  skipped: z.array(z.object({ agent: evalAgentName, reason: EvalLaunchRefusal })),
});
export type EvalRunsStarted = z.infer<typeof EvalRunsStarted>;

/** Response of `GET /pulls/:id/eval-cases`: the findings of the PR that have a case. */
export const PullEvalCases = z.array(z.object({ finding_id: z.string(), case_id: z.string() }));
export type PullEvalCases = z.infer<typeof PullEvalCases>;

/** Response of `GET /eval/dashboard`. */
export const EvalDashboard = z.object({
  agents: z.array(
    z.object({
      agent: EvalAgent,
      cases_total: z.number().int(),
      estimate: EvalEstimate,
      latest_done: EvalRunRecord.nullable(),
      /** Newest full run of any status. */
      newest: EvalRunRecord.nullable(),
      /** Recall of the last `done` runs that have one, oldest first. */
      recall: z.array(z.number()),
    }),
  ),
  /** Full runs of all agents, newest first. */
  runs: z.array(EvalRunRecord),
  has_more: z.boolean(),
});
export type EvalDashboard = z.infer<typeof EvalDashboard>;

export const EvalTrialResult = z.object({
  /** From 1. */
  trial: z.number().int(),
  status: z.enum(['waiting', 'done', 'failed']),
  passed: z.boolean().nullable(),
  /** In the order of the expectations of the case; empty unless `done`. */
  expectations: z.array(z.enum(['found', 'missed', 'flagged', 'not_flagged'])),
  /** Kept findings. */
  findings: z.array(
    z.object({ finding: Finding, match: z.enum(['correct', 'wrong', 'unlabelled']) }),
  ),
  /** Dropped citations. */
  dropped: z.array(z.object({ finding: Finding, reason: z.string() })),
  error: z.string().nullable(),
  duration_ms: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
  cost_estimated: z.boolean(),
  /** A call of the trial has no known cost. */
  cost_incomplete: z.boolean(),
});
export type EvalTrialResult = z.infer<typeof EvalTrialResult>;

export const EvalCaseResult = z.object({
  case: EvalCaseSnapshot,
  /** The case was not deleted since. */
  exists: z.boolean(),
  state: EvalCaseOutcome,
  passed_trials: z.number().int(),
  trials: z.array(EvalTrialResult),
});
export type EvalCaseResult = z.infer<typeof EvalCaseResult>;

/** Response of `GET /eval-cases/:id`. */
export const EvalCaseView = z.object({
  case: EvalCase,
  last_result: z
    .object({
      run_id: z.string(),
      ran_at: z.string(),
      changed: z.boolean(),
      result: EvalCaseResult,
    })
    .nullable(),
});
export type EvalCaseView = z.infer<typeof EvalCaseView>;

/** Response of `GET /eval-runs/:id`. */
export const EvalRunDetail = z.object({
  run: EvalRunRecord,
  config: EvalConfig,
  cases: z.array(EvalCaseResult),
});
export type EvalRunDetail = z.infer<typeof EvalRunDetail>;

const evalComparisonSide = z.object({
  run: EvalRunRecord,
  config: EvalConfig,
  /** Provider, model, strategy or system prompt is not the agent's present one. */
  differs_from_agent: z.boolean(),
  skills_differ_from_agent: z.boolean(),
});

const evalComparisonCase = z
  .object({ state: EvalCaseOutcome, passed_trials: z.number().int() })
  .nullable();

/** Response of `GET /eval-runs/compare`. */
export const EvalComparison = z.object({
  /** The older run. */
  left: evalComparisonSide,
  right: evalComparisonSide,
  /** Why the runs are not comparable; empty = they are. */
  reasons: z.array(z.enum(['dataset', 'scoring', 'incomplete'])),
  /** Null when the runs are not comparable. */
  delta: EvalDelta.nullable(),
  changed_fields: z.array(z.enum(['provider', 'model', 'strategy', 'system_prompt'])),
  skill_changes: z.array(
    z.object({ name: z.string(), change: z.enum(['added', 'removed', 'moved', 'text']) }),
  ),
  /** Same prompt version, other skills. */
  only_skills_changed: z.boolean(),
  cases: z.array(
    z.object({
      name: z.string(),
      left: evalComparisonCase,
      right: evalComparisonCase,
      /** Passed in one run and failed in the other. */
      changed: z.boolean(),
      in_both: z.boolean(),
    }),
  ),
});
export type EvalComparison = z.infer<typeof EvalComparison>;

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
