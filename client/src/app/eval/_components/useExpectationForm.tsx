"use client";

import React from "react";
import { EvalCaseDialog, type EvalCaseSource } from "@/components/eval-case";
import type { AddExpectation } from "@/components/eval-runs";

/** "Add as expectation" of the run details: the case form over them, until it is closed. */
export function useExpectationForm() {
  const [source, setSource] = React.useState<EvalCaseSource | null>(null);
  const onAddExpectation: AddExpectation = (caseId, add) => setSource({ kind: "case", caseId, add });
  return {
    onAddExpectation,
    form: source && <EvalCaseDialog source={source} onClose={() => setSource(null)} />,
  };
}
