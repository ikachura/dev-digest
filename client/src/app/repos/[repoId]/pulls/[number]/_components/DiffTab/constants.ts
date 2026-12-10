/* DiffTab constants — Smart Diff role presentation and the default file order. */
import type { SmartDiffRole } from "@devdigest/shared";

/** Message keys (in `prReview`) and the marker colour of each Smart Diff role. */
export const ROLE_META: Record<SmartDiffRole, { label: string; subtitle: string; color: string }> = {
  core: { label: "smartDiff.coreLabel", subtitle: "smartDiff.coreSubtitle", color: "var(--accent)" },
  tests: { label: "smartDiff.testsLabel", subtitle: "smartDiff.testsSubtitle", color: "var(--ok)" },
  wiring: { label: "smartDiff.wiringLabel", subtitle: "smartDiff.wiringSubtitle", color: "var(--info)" },
  docs: { label: "smartDiff.docsLabel", subtitle: "smartDiff.docsSubtitle", color: "var(--text-secondary)" },
  boilerplate: {
    label: "smartDiff.boilerplateLabel",
    subtitle: "smartDiff.boilerplateSubtitle",
    color: "var(--stale)",
  },
};

/** Groups that start collapsed (whole group hidden) — low review value. */
export const COLLAPSED_ROLES: ReadonlySet<SmartDiffRole> = new Set<SmartDiffRole>(["docs", "boilerplate"]);

export type DiffOrder = "smart" | "original";

/** Smart order is the default (D12); the choice resets when the tab remounts. */
export const DEFAULT_ORDER: DiffOrder = "smart";

/** Skeleton rows shown while the Smart Diff loads. */
export const SKELETON_ROWS = 3;
