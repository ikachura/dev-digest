import type { CiPostAs, CiTrigger } from "@devdigest/shared";

export const WIZARD_WIDTH = 720;

export const STEPS = ["target", "preview", "configure", "install"] as const;

/** In the order in which they are written to the workflow. */
export const TRIGGERS: CiTrigger[] = ["opened", "synchronize", "reopened"];
export const DEFAULT_TRIGGERS: CiTrigger[] = ["opened", "synchronize"];

export const POST_AS: CiPostAs[] = ["github_review", "pr_comment", "none"];

export const SECRET_NAME = "OPENROUTER_API_KEY";
export const GUIDE_URL = "https://github.com/ikachura/dev-digest/blob/main/docs/export-to-ci.md";

/** Copy of `CI_WORKFLOW_MAX_BYTES` (contracts/eval-ci.ts): importing its value breaks `next dev`. */
export const WORKFLOW_MAX_BYTES = 64 * 1024;
