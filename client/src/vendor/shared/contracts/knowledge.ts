import { z } from 'zod';

/**
 * Conformance, Onboarding, Eval, Memory, Conventions, Skills,
 * Agents and their DTOs.
 */

// ---- Conformance ----
export const ConformanceStatus = z.enum(['implemented', 'missing', 'out_of_scope']);
export type ConformanceStatus = z.infer<typeof ConformanceStatus>;

export const ConformanceItem = z.object({
  requirement: z.string(),
  status: ConformanceStatus,
  evidence_file: z.string().nullish(),
  notes: z.string().nullish(),
});
export type ConformanceItem = z.infer<typeof ConformanceItem>;

export const Conformance = z.object({
  spec_id: z.string(),
  spec_title: z.string(),
  items: z.array(ConformanceItem),
  completeness_pct: z.number().min(0).max(100),
});
export type Conformance = z.infer<typeof Conformance>;

// ---- Onboarding ----
/** Why a tour has no model text, or why an attempt saved nothing. */
export const OnboardingReason = z.enum([
  'no_clone',
  'no_source_files',
  'index_off',
  'index_missing',
  'index_degraded',
  'index_failed',
  'no_api_key',
  'model_timeout',
  'model_failed',
  'invalid_answer',
]);
export type OnboardingReason = z.infer<typeof OnboardingReason>;

/** What code found about a file; shown when the model gave no explanation. */
export const OnboardingFact = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('entry'), routes: z.array(z.string()), crons: z.array(z.string()) }),
  z.object({ kind: z.literal('chain'), files: z.array(z.string()) }),
  z.object({ kind: z.literal('comment'), line: z.number().int(), text: z.string() }),
  z.object({ kind: z.literal('no_test') }),
]);
export type OnboardingFact = z.infer<typeof OnboardingFact>;

export const OnboardingFile = z.object({
  path: z.string(),
  /** Model text. */
  text: z.string().nullable(),
  fact: OnboardingFact.nullable(),
});
export type OnboardingFile = z.infer<typeof OnboardingFile>;

export const OnboardingIndexWarning = z.enum(['over_limit', 'too_large', 'incomplete']);
export type OnboardingIndexWarning = z.infer<typeof OnboardingIndexWarning>;

/** Sections made from the code index. */
export const OnboardingIndexSection = z.enum(['critical_paths', 'reading_path', 'first_tasks']);
export type OnboardingIndexSection = z.infer<typeof OnboardingIndexSection>;

export const Onboarding = z.object({
  /** null = full tour; otherwise a skeleton, made without the model. */
  reason: OnboardingReason.nullable(),
  /** Indexed commit the tour was made from. */
  commit: z.string().nullable(),
  generated_at: z.string(),
  index: z
    .object({
      files: z.number().int(),
      source_files: z.number().int(),
      /** null = no warning; an empty list = the numbers differ without a known reason. */
      warning: z.array(OnboardingIndexWarning).nullable(),
    })
    .nullable(),
  overview: z.object({
    text: z.string().nullable(),
    diagram: z.string().nullable(), // mermaid, built by code
    dependencies: z.array(z.string()),
    folders: z.array(z.string()),
    routes: z.number().int().nullable(),
  }),
  critical_paths: z.array(OnboardingFile),
  commands: z.array(z.string()),
  reading_path: z.array(OnboardingFile),
  first_tasks: z.array(OnboardingFile),
  /** Sections whose index data is not available, as opposed to "nothing was found". */
  missing: z.array(OnboardingIndexSection),
});
export type Onboarding = z.infer<typeof Onboarding>;

export const OnboardingState = z.object({
  tour: Onboarding.nullable(),
  /** Why no tour can be generated at all. */
  unavailable: z.enum(['no_clone', 'no_source_files']).nullable(),
  generating: z.boolean(),
  outdated: z.boolean(),
  /** Why the last attempt left the saved tour unchanged. */
  failure: OnboardingReason.nullable(),
});
export type OnboardingState = z.infer<typeof OnboardingState>;

// ---- Eval ----
/**
 * What a review of a case must or must not report, by file and lines of the new side of
 * the diff. Severity, category and title are labels and are not scored. Their values repeat
 * `Severity` and `FindingCategory`: this file imports no neighbour, because the client loads
 * it at run time.
 */
export const EvalExpectation = z
  .object({
    type: z.enum(['must_find', 'must_not_flag']),
    file: z.string(),
    start_line: z.number().int(),
    end_line: z.number().int(),
    severity: z.enum(['CRITICAL', 'WARNING', 'SUGGESTION']).optional(),
    category: z.enum(['bug', 'security', 'perf', 'style', 'test']).optional(),
    title: z.string().optional(),
  })
  .strict();
export type EvalExpectation = z.infer<typeof EvalExpectation>;

/** Title and description of the PR a case was made from. */
export const EvalCaseMeta = z.object({
  title: z.string().nullable(),
  description: z.string().nullable(),
});
export type EvalCaseMeta = z.infer<typeof EvalCaseMeta>;

export const EvalCase = z.object({
  id: z.string(),
  agent_id: z.string(),
  finding_id: z.string().nullable(),
  name: z.string(),
  input_diff: z.string(),
  input_meta: EvalCaseMeta,
  /** An empty list means that any finding is wrong. */
  expected_output: z.array(EvalExpectation),
  notes: z.string().nullable(),
});
export type EvalCase = z.infer<typeof EvalCase>;

const evalMetric = z.number().min(0).max(1).nullable();
/** Lowest and highest value over the trial rounds that have a value. */
const evalSpread = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]).nullable();

/** Metrics of an eval run. Null = the divisor is 0, never 0% or 100%. */
export const EvalRun = z.object({
  recall: evalMetric,
  precision: evalMetric,
  /** Shown as "Grounding pass rate". */
  citation_accuracy: evalMetric,
  /** Passed cases and all cases. */
  traces_passed: z.number().int(),
  traces_total: z.number().int(),
  /** Null for a run with 1 trial per case. */
  spread: z
    .object({ recall: evalSpread, precision: evalSpread, citation_accuracy: evalSpread })
    .nullable(),
});
export type EvalRun = z.infer<typeof EvalRun>;

// ---- Memory ----
export const MemoryScope = z.enum(['repo', 'global', 'team']);
export type MemoryScope = z.infer<typeof MemoryScope>;

export const MemoryKind = z.enum([
  'decision',
  'convention',
  'preference',
  'fact',
  'learning',
]);
export type MemoryKind = z.infer<typeof MemoryKind>;

export const MemorySource = z.object({
  pr: z.number().int().nullish(),
  context: z.string(),
});
export type MemorySource = z.infer<typeof MemorySource>;

export const MemoryItem = z.object({
  content: z.string(),
  scope: MemoryScope,
  kind: MemoryKind,
  confidence: z.number().min(0).max(1),
  sources: z.array(MemorySource),
});
export type MemoryItem = z.infer<typeof MemoryItem>;

// ---- Skills ----
export const SkillType = z.enum(['rubric', 'convention', 'security', 'custom']);
export type SkillType = z.infer<typeof SkillType>;

export const SkillSource = z.enum(['manual', 'imported_url', 'extracted', 'community']);
export type SkillSource = z.infer<typeof SkillSource>;

/** Rule of the prompt-injection tripwire that matched a skill body. */
export const InjectionRule = z.enum([
  'override',
  'role_spoof',
  'delimiter',
  'exfiltration',
  'remote_exec',
  'verdict',
  'hidden_text',
]);
export type InjectionRule = z.infer<typeof InjectionRule>;

/** One suspicious instruction in a skill body: the rule, its line and the line's text. */
export const InjectionFlag = z.object({
  rule: InjectionRule,
  line: z.number().int().positive(),
  excerpt: z.string(),
});
export type InjectionFlag = z.infer<typeof InjectionFlag>;

export const Skill = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  type: SkillType,
  source: SkillSource,
  body: z.string(),
  enabled: z.boolean(),
  version: z.number().int(),
  evidence_files: z.array(z.string()).nullish(),
  // Number of agents linked to the skill (agent_skills rows). Filled by
  // GET /skills and GET /skills/:id; never stored.
  agent_count: z.number().int().nonnegative().optional(),
  // Suspicious instructions in the body (prompt-injection tripwire), computed on
  // read and never stored. Non-empty → the skill cannot be linked to an agent and
  // is never sent to the model.
  injection_flags: z.array(InjectionFlag).optional(),
});
export type Skill = z.infer<typeof Skill>;

/** Skill name: kebab-case slug, unique per workspace. */
export const SkillName = z
  .string()
  .max(64)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lowercase kebab-case, e.g. no-then-chains');

export const SkillInput = z.object({
  name: SkillName,
  description: z.string().trim().min(1).max(500),
  type: SkillType,
  body: z.string().min(1).max(50_000),
});
export type SkillInput = z.infer<typeof SkillInput>;

export const CreateSkillBody = SkillInput.extend({
  enabled: z.boolean().optional(),
  source: z.enum(['manual', 'imported_url']).optional(),
});
export type CreateSkillBody = z.infer<typeof CreateSkillBody>;

export const UpdateSkillBody = SkillInput.partial()
  .extend({ enabled: z.boolean().optional() })
  .refine((b) => Object.values(b).some((v) => v !== undefined), {
    message: 'Provide at least one field to update',
  });
export type UpdateSkillBody = z.infer<typeof UpdateSkillBody>;

/** An immutable snapshot of a skill's versioned fields (skill_versions row). */
export const SkillVersion = z.object({
  version: z.number().int(),
  body: z.string(),
  // Metadata at this version; null on snapshots taken before it was tracked.
  name: z.string().nullish(),
  description: z.string().nullish(),
  type: SkillType.nullish(),
  /** Version this snapshot was restored from; null for an ordinary save. */
  restored_from: z.number().int().nullish(),
  created_at: z.string(),
});
export type SkillVersion = z.infer<typeof SkillVersion>;

/** Import: a .md or .zip file, base64-encoded (max 1 MB decoded). Parse only. */
export const SkillImportRequest = z.object({
  filename: z.string().min(1).max(255),
  content_base64: z.string().min(1).max(1_400_000),
});
export type SkillImportRequest = z.infer<typeof SkillImportRequest>;

/** Import from URL: one markdown file (https, or http on localhost); parse only. */
export const SkillImportUrlRequest = z.object({
  url: z.string().trim().min(1).max(2048),
  /** Optional name; wins over the file's frontmatter when it is valid kebab-case. */
  name: z.string().trim().max(64).optional(),
});
export type SkillImportUrlRequest = z.infer<typeof SkillImportUrlRequest>;

export const SkillImportPreview = z.object({
  name: z.string(),
  description: z.string(),
  type: SkillType,
  body: z.string(),
  /** Path of the markdown the skill was taken from (inside the archive for .zip). */
  source_file: z.string(),
  /** Archive entries that were NOT used — never extracted to disk, never executed. */
  ignored_files: z.array(z.string()),
  warnings: z.array(z.string()),
  /** Suspicious instructions in the body; saving is still allowed, linking is not. */
  injection_flags: z.array(InjectionFlag),
});
export type SkillImportPreview = z.infer<typeof SkillImportPreview>;

export const CommunitySkill = z.object({
  name: z.string(),
  repo: z.string(),
  stars: z.number().int(),
  lang: z.string(),
  desc: z.string(),
});
export type CommunitySkill = z.infer<typeof CommunitySkill>;

// ---- Conventions ----
export const ConventionStatus = z.enum(['pending', 'accepted', 'rejected']);
export type ConventionStatus = z.infer<typeof ConventionStatus>;

export const ConventionCandidate = z.object({
  id: z.string(),
  rule: z.string(),
  evidence_path: z.string(),
  evidence_snippet: z.string(),
  confidence: z.number().min(0).max(1),
  accepted: z.boolean(),
  // HW2 — review decision (`accepted` mirrors status === 'accepted'), the evidence
  // line range located by code, and when the candidate was extracted.
  status: ConventionStatus.optional(),
  evidence_start_line: z.number().int().nullish(),
  evidence_end_line: z.number().int().nullish(),
  created_at: z.string().nullish(),
});
export type ConventionCandidate = z.infer<typeof ConventionCandidate>;

/** GET /repos/:id/conventions */
export const ConventionList = z.object({
  items: z.array(ConventionCandidate),
  last_scan_at: z.string().nullable(),
});
export type ConventionList = z.infer<typeof ConventionList>;

/** POST /repos/:id/conventions/extract */
export const ExtractConventionsResult = z.object({
  items: z.array(ConventionCandidate),
  last_scan_at: z.string().nullable(),
  sampled_files: z.array(z.string()),
  /** Candidates dropped by code: evidence not found, or a duplicate rule. */
  dropped: z.number().int().nonnegative(),
});
export type ExtractConventionsResult = z.infer<typeof ExtractConventionsResult>;

/** PATCH /repos/:id/conventions/:conventionId */
export const UpdateConventionBody = z
  .object({
    rule: z.string().trim().min(1).max(500).optional(),
    status: ConventionStatus.optional(),
  })
  .refine((b) => b.rule !== undefined || b.status !== undefined, {
    message: 'Provide rule and/or status',
  });
export type UpdateConventionBody = z.infer<typeof UpdateConventionBody>;

/** POST /repos/:id/conventions/skill — a `convention` skill (source `extracted`). */
export const CreateConventionSkillBody = SkillInput.omit({ type: true }).extend({
  convention_ids: z.array(z.string().uuid()).min(1).max(100),
});
export type CreateConventionSkillBody = z.infer<typeof CreateConventionSkillBody>;

// ---- Agents ----
// 'openrouter' routes through the OpenAI-compatible API (OpenAIProvider with a
// custom baseURL) — used by the CI runner for cheap models (DeepSeek/GLM/MiniMax).
export const Provider = z.enum(['openai', 'anthropic', 'openrouter']);
export type Provider = z.infer<typeof Provider>;

// Review execution strategy (matches @devdigest/reviewer-core's ReviewStrategy):
//  - single-pass: send the WHOLE diff in ONE model call (default)
//  - map-reduce:  one model call PER changed file (for very large diffs)
//  - auto:        single-pass, switching to map-reduce when the diff is large
export const ReviewStrategy = z.enum(['single-pass', 'map-reduce', 'auto']);
export type ReviewStrategy = z.infer<typeof ReviewStrategy>;

// CI gate policy — when a review should BLOCK (REQUEST_CHANGES + fail the check)
// vs just comment. Deterministic from finding severities, NOT the model's verdict:
//  - never:    never block, always comment (advisory only)
//  - critical: block iff >=1 CRITICAL finding (default)
//  - warning:  block iff >=1 WARNING or CRITICAL finding
//  - any:      block iff >=1 finding of any severity
export const CiFailOn = z.enum(['never', 'critical', 'warning', 'any']);
export type CiFailOn = z.infer<typeof CiFailOn>;

export const Agent = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  provider: Provider,
  model: z.string(),
  system_prompt: z.string(),
  output_schema: z.unknown().nullish(),
  enabled: z.boolean(),
  version: z.number().int(),
  strategy: ReviewStrategy.default('single-pass'),
  ci_fail_on: CiFailOn.default('critical'),
  // Inject repo-intel context (repo skeleton + callers + rank note) into this
  // agent's review prompt. Default on; gated again by the global flag.
  repo_intel: z.boolean().default(true),
  // Number of skills linked to the agent (agent_skills rows). Filled by
  // GET /agents and GET /agents/:id; optional so older payloads still parse.
  skill_count: z.number().int().nonnegative().optional(),
});
export type Agent = z.infer<typeof Agent>;

export const AgentSkillLink = z.object({
  agent_id: z.string(),
  skill_id: z.string(),
  order: z.number().int(),
});
export type AgentSkillLink = z.infer<typeof AgentSkillLink>;

// The immutable config snapshot captured in `agent_versions` whenever an agent's
// config changes (everything but `enabled`). Mirrors the shape written by the
// agents repository — provider/model/prompt/output_schema/strategy/gate/repo_intel
// plus the ordered skill ids linked at snapshot time. Used for reproducibility
// (eval replays a past version) and for surfacing an agent's edit history.
export const AgentVersionConfig = z.object({
  provider: Provider,
  model: z.string(),
  system_prompt: z.string(),
  output_schema: z.unknown().nullish(),
  strategy: ReviewStrategy,
  ci_fail_on: CiFailOn,
  repo_intel: z.boolean(),
  skills: z.array(z.string()),
});
export type AgentVersionConfig = z.infer<typeof AgentVersionConfig>;

export const AgentVersion = z.object({
  agent_id: z.string(),
  version: z.number().int(),
  config: AgentVersionConfig,
  created_at: z.string(),
});
export type AgentVersion = z.infer<typeof AgentVersion>;
