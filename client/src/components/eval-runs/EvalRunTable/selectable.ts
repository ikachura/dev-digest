import type { EvalRunRecord } from "@devdigest/shared";

/** Only a run with a score can be compared (AC-60). */
export const canCompare = (run: EvalRunRecord) => run.status === "done" || run.status === "partial";
