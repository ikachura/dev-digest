import React from "react";
import type { EvalAgentView, EvalRunDetail, EvalRunRecord } from "@devdigest/shared";
import { isNotFound, useStartedEvalRun } from "@/lib/hooks/eval-runs";

interface FollowedRun {
  /** For RunProgress: the run in progress, else the one that was in progress last, else the newest. */
  run: EvalRunRecord | null;
  /** A case run that was in progress here and has ended, for CaseRunOutcome. */
  endedCaseRun: EvalRunDetail | null;
  /** Follow a case run that was just started: it can end before the view is read again. */
  followCaseRun: (runId: string) => void;
}

/** The view names a case run only while it is in progress; after that it has to be read itself. */
export function useFollowedRun(view: EvalAgentView | undefined): FollowedRun {
  const [last, setLast] = React.useState<Pick<EvalRunRecord, "id" | "kind"> | null>(null);
  const running = view?.running ?? null;
  if (running && running.id !== last?.id) setLast({ id: running.id, kind: running.kind });

  const isCase = last?.kind === "case";
  const query = useStartedEvalRun(isCase ? last.id : null);
  // The last data survives a 404, so a run deleted with its agent may still say "running".
  const detail = isCase && query.data && !isNotFound(query.error) ? query.data : null;

  return {
    run: running ?? (isCase ? (detail?.run ?? null) : (view?.runs[0] ?? null)),
    endedCaseRun: !running && detail && detail.run.status !== "running" ? detail : null,
    followCaseRun: (runId) => setLast({ id: runId, kind: "case" }),
  };
}
