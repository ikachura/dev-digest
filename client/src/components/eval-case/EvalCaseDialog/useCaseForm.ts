import React from "react";
import { newSideLines } from "@devdigest/shared/diff-parser";
import { checkEvalCase, type EvalCaseProblem } from "@devdigest/shared/eval-rules";
import { useRunEvalCase, useSaveEvalCase } from "@/lib/hooks/eval-cases";
import { parseExpected, runFailure, sameValues, saveFailure, startNew, toInput } from "./helpers";
import type { CaseFailure, CaseStart, CaseValues } from "./types";

const NOT_LOADED = startNew("").values;

/** State of the case form: values, problems, and Save / Run case. */
export function useCaseForm(start: CaseStart | null, onSaved: () => void) {
  const [edited, setEdited] = React.useState<CaseValues | null>(null);
  const [saved, setSaved] = React.useState<{ caseId: string; values: CaseValues } | null>(null);
  const [attempted, setAttempted] = React.useState(false);
  const [busy, setBusy] = React.useState<"save" | "run" | null>(null);
  const [failure, setFailure] = React.useState<CaseFailure | null>(null);
  const [runId, setRunId] = React.useState<string | null>(null);
  const saveCase = useSaveEvalCase();
  const runCase = useRunEvalCase();

  const values = edited ?? start?.values ?? NOT_LOADED;
  const baseline = saved?.values ?? start?.baseline ?? NOT_LOADED;
  const caseId = saved?.caseId ?? start?.caseId ?? null;

  const parsed = React.useMemo(() => parseExpected(values.expected.text), [values.expected.text]);
  const newSide = React.useMemo(() => newSideLines(values.diff), [values.diff]);
  const input = parsed.ok ? toInput(values, parsed.list) : null;
  const ownProblems = input ? checkEvalCase(input, newSide) : [];

  let problems: EvalCaseProblem[] = [];
  if (failure?.kind === "problems") problems = failure.problems;
  else if (attempted) problems = ownProblems;

  const change = (patch: Partial<CaseValues>) => {
    setEdited({ ...values, ...patch });
    setFailure(null);
  };

  const submit = async (action: "save" | "run") => {
    setAttempted(true);
    const { agentId } = values;
    if (!input || !agentId || ownProblems.length > 0) return;
    setFailure(null);
    setBusy(action);
    try {
      let id: string;
      try {
        const result = await saveCase.mutateAsync({
          caseId,
          agentId,
          input: caseId ? input : { ...input, finding_id: start?.findingId },
        });
        id = caseId ?? result.id;
      } catch (err) {
        setFailure(saveFailure(err));
        return;
      }
      // From now on it is a saved case, also when its run is refused (P8).
      setSaved({ caseId: id, values });
      if (action === "save") {
        onSaved();
        return;
      }
      try {
        setRunId((await runCase.mutateAsync(id)).run_id);
      } catch (err) {
        setFailure(runFailure(err));
      }
    } finally {
      setBusy(null);
    }
  };

  return {
    values,
    caseId,
    parsed,
    problems,
    failure,
    busy,
    runId,
    dirty: !!start && !sameValues(values, baseline),
    canSubmit: !!start && parsed.ok && !!values.agentId && !busy,
    change,
    submit,
  };
}
