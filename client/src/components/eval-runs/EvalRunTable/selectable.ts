import type { EvalRunRecord } from "@devdigest/shared";

/** Only a run with a score can be compared (AC-60). The same rule as `isComparedRun` in
    server/src/modules/eval-views/service.ts; the lists here hold full runs only. */
export const canCompare = (run: EvalRunRecord) => run.status === "done" || run.status === "partial";
