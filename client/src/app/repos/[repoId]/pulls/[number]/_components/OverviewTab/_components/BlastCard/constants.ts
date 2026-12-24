import type { BlastIndexReason } from "@devdigest/shared";

export type BlastViewMode = "tree" | "graph";
export const VIEW_MODES: readonly BlastViewMode[] = ["tree", "graph"];

/* ---- tree limits (D17) ---- */
export const INITIAL_SYMBOLS = 8;
export const MORE_SYMBOLS = 20;
export const EXPANDED_SYMBOLS = 3;
export const INITIAL_CALLERS = 5;

/* ---- graph limits (D17) ---- */
export const GRAPH_SYMBOLS = 3;
export const GRAPH_CALLERS = 6;

/** Characters of the indexed commit shown in the basis line. */
export const SHORT_SHA = 7;

/** Reasons a rebuild cannot fix, so no button is offered (D16). */
export const NOT_REBUILDABLE: ReadonlySet<BlastIndexReason> = new Set<BlastIndexReason>(["flag_off", "repo_too_large"]);

/** Prior pull requests shown before "show all". */
export const INITIAL_PRIOR_PULLS = 5;

/* ---- index rebuild ---- */
export const REBUILD_TIMEOUT_MS = 150_000;
export const REBUILD_POLL_MS = 1_500;
