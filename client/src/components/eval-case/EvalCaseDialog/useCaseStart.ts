import React from "react";
import { useEvalCase, useEvalDraft } from "@/lib/hooks/eval-cases";
import { startFromCase, startFromDraft, startNew } from "./helpers";
import type { CaseStart, EvalCaseSource } from "./types";

/** Data read after the form was opened; a cached answer can be older than the last save. */
function fresh<T>(query: { data: T | undefined; isFetchedAfterMount: boolean; isError: boolean }): T | undefined {
  return query.isFetchedAfterMount && !query.isError ? query.data : undefined;
}

/** Loads the content of the form once. Later reads do not touch what the user has typed. */
export function useCaseStart(source: EvalCaseSource) {
  const [start, setStart] = React.useState<CaseStart | null>(() =>
    source.kind === "new" ? startNew(source.agentId) : null,
  );
  const draft = useEvalDraft(!start && source.kind === "finding" ? source.findingId : null);
  const draftData = fresh(draft);
  // The finding may have got its case in another tab (AC-8).
  const caseId = source.kind === "case" ? source.caseId : draftData?.case_id;
  const view = useEvalCase(start ? null : caseId);
  const viewData = fresh(view);

  if (!start) {
    if (viewData) setStart(startFromCase(viewData, source));
    else if (draftData && !draftData.case_id) setStart(startFromDraft(draftData));
  }

  const query = caseId ? view : draft;
  return { start, error: start ? null : query.error, retry: () => void query.refetch() };
}
