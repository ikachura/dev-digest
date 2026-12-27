import React from "react";
import type { EvalAgentView, EvalRunDetail, EvalRunRecord } from "@devdigest/shared";
import { isNotFound, useStartedEvalRun } from "@/lib/hooks/eval-runs";

interface FollowedRun {
  /** For RunProgress: the run in progress, else the one that was in progress last, else the newest.
      Null when the last one has ended outside the shown period: another run must not stand for it. */
  run: EvalRunRecord | null;
  /** A case run that was in progress here and has ended, for CaseRunOutcome. */
  endedCaseRun: EvalRunDetail | null;
  /** Follow a case run that was just started: it can end before the view is read again. */
  followCaseRun: (runId: string) => void;
}

/** The view names a case run only while it is in progress; after that it has to be read itself. */
export function useFollowedRun(view: EvalAgentView | undefined): FollowedRun {
  const [last, setLast] = React.useState<Pick<EvalRunRecord, "id" | "kind" | "ran_at"> | null>(null);
  const running = view?.running ?? null;
  if (running && running.id !== last?.id) setLast({ id: running.id, kind: running.kind, ran_at: running.ran_at });

  const isCase = last?.kind === "case";
  const query = useStartedEvalRun(isCase ? last.id : null);
  // The last data survives a 404, so a run deleted with its agent may still say "running".
  const read = isCase && query.data && !isNotFound(query.error) ? query.data : null;

  const newest = view?.runs[0] ?? null;
  // A full run that began after the followed one is the news now, also if it was never seen running.
  const replaced = read !== null && newest !== null && newest.ran_at > read.run.ran_at;
  const detail = replaced ? null : read;
  const shown = isCase && !replaced ? (detail?.run ?? null) : newest;
  const outside = last?.kind === "full" && shown !== null && shown.id !== last.id && shown.ran_at < last.ran_at;

  return {
    run: running ?? (outside ? null : shown),
    endedCaseRun: !running && detail && detail.run.status !== "running" ? detail : null,
    followCaseRun: (runId) => setLast({ id: runId, kind: "case", ran_at: "" }),
  };
}
