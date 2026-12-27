"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalRunDetail } from "@devdigest/shared";
import { RunStatus } from "../RunStatus";

const ROOT: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "flex-start",
  gap: 12,
  padding: "10px 14px",
  fontSize: 13,
  borderRadius: 8,
  border: "1px solid var(--border)",
  background: "var(--bg-elevated)",
};
const TITLE: React.CSSProperties = { fontWeight: 600, overflowWrap: "anywhere" };
const ERROR: React.CSSProperties = {
  flexBasis: "100%",
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  color: "var(--crit)",
};

/** How a case run ended. It is in no history, so without this a failed one would leave no trace. */
export function CaseRunOutcome({ detail: { run, cases } }: { detail: EvalRunDetail }) {
  const t = useTranslations("evalRuns");
  const title = t("caseRun", { name: cases[0]?.case.name ?? "—" });
  return (
    <div role="group" aria-label={title} style={ROOT}>
      <span style={TITLE}>{title}</span>
      <RunStatus run={run} />
      {run.error && <div style={ERROR}>{run.error}</div>}
    </div>
  );
}
