import type { ExpectationDraft } from "./types";

export const DRAWER_WIDTH = 860;

export const EXPECTATION_TYPES = ["must_find", "must_not_flag"] as const;
export const SEVERITIES = ["CRITICAL", "WARNING", "SUGGESTION"] as const;
export const CATEGORIES = ["bug", "security", "perf", "style", "test"] as const;

/** "Finding skeleton": the lines are empty, so it cannot be saved before they are filled. */
export const SKELETON: ExpectationDraft = { type: "must_find", file: "", start_line: null, end_line: null };
