/**
 * All tunables in one place. No logic here — just the knobs the rest of the package reads.
 * Nothing in this module imports from another src module (it is the bottom of the dependency
 * graph): config knows nothing of runtime, scoring, or the SDK.
 */

// --- Models -----------------------------------------------------------------
// Cheap model under test by default; the judge is a stronger model.
export const EVAL_MODEL = process.env.EVAL_MODEL ?? "claude-haiku-4-5";
export const EVAL_JUDGE_MODEL = process.env.EVAL_JUDGE_MODEL ?? "claude-sonnet-5-6";
export const MAX_TURNS = Number(process.env.EVAL_MAX_TURNS ?? "8");
/** "subscription" = Claude Code login; "openrouter" = OPENROUTER_API_KEY. */
export const EVAL_BACKEND = process.env.EVAL_BACKEND ?? "subscription";

// --- Limits of one run --------------------------------------------------------
export const RUN_TIMEOUT_MS = Number(process.env.EVAL_RUN_TIMEOUT_MS ?? "240000");
export const OPENROUTER_MAX_TOKENS = 8192;
/** End of the CI job (ms since 1970): after it no run starts, so the summary is still written. */
export const DEADLINE = Number(process.env.EVAL_DEADLINE ?? "Infinity");
/** Time a new run may take now. 0 = none left. */
export const timeLeft = (limit = RUN_TIMEOUT_MS, now = Date.now()): number => Math.max(0, Math.min(limit, DEADLINE - now));

// --- Configuration tag ------------------------------------------------------
// "candidate" = artifact injected (normal). "baseline" = no artifact (benchmark lift baseline).
export const EVAL_CONFIG = process.env.EVAL_CONFIG ?? "candidate";
export const IS_BASELINE = EVAL_CONFIG === "baseline";
/** In CI a failed blocking case is voted 2 of 3 (src/ci/policy.ts). */
export const IS_CI = process.env.EVAL_CI === "1";

// --- Scoring / statistics thresholds ---------------------------------------
export const DEFAULT_THRESHOLD = 0.6; // share of judge practices a case needs; code checks must all pass
export const FLAKY_LOW = 0.2; // pass rate strictly inside (20%, 80%) is "flaky"
export const FLAKY_HIGH = 0.8;
export const COST_REGRESSION_RATIO = 1.25; // candidate mean tokens > 125% of baseline

// --- Tool allow-lists -------------------------------------------------------
// Subagent-spawning tool name varies by harness; count both.
export const SPAWN_TOOLS = new Set(["Task", "Agent"]);
/** An agent under test gets only those of its declared tools that are in this list. */
export const AGENT_TOOLS = ["Read", "Grep", "Glob", "Skill"];
/** The workflow tier runs against the LIVE repo, so this stays read-only. */
export const WORKFLOW_ALLOWED_TOOLS = ["Read", "Grep", "Glob", "Task", "Agent", "Skill"];
/** Never available to a model under test, whatever a case or an agent definition asks for. */
export const DISALLOWED_TOOLS = ["Bash", "Write", "Edit", "MultiEdit", "NotebookEdit", "WebFetch", "WebSearch"] as const;
/** Not readable in an eval: the expected answers (cases, spec), private notes, secrets. */
export const DENIED_IN_REPO = ["evals/**", "specs/SPEC-10*", "my-learning/**", "*.local.md", "**/.env*"];
export const DENIED_ELSEWHERE = ["~/.devdigest/**", "//proc/**"];

// --- Output verbosity -------------------------------------------------------
// Set EVAL_QUIET to suppress per-run trace/verdict spam during multi-run aggregation.
export const QUIET = Boolean(process.env.EVAL_QUIET);
