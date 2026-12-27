"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalRunRecord } from "@devdigest/shared";
import { isIncomplete } from "../format";
import { shared } from "../styles";

const ROOT: React.CSSProperties = { display: "inline-flex", flexDirection: "column", gap: 2 };
const INCOMPLETE: React.CSSProperties = { ...shared.sub, color: "var(--warn)" };

/** "8 of 10" cases; "—" without a score, marked for a `partial` run. */
export function PassedCases({ run }: { run: Pick<EvalRunRecord, "score" | "status"> }) {
  const t = useTranslations("evalRuns");
  if (!run.score) return <span>—</span>;
  return (
    <span className="tnum" style={ROOT}>
      <span>{t("caseCount", { passed: run.score.traces_passed, total: run.score.traces_total })}</span>
      {isIncomplete(run) && <span style={INCOMPLETE}>{t("incomplete")}</span>}
    </span>
  );
}
