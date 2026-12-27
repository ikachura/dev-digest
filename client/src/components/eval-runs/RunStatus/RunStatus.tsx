"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, type IconName } from "@devdigest/ui";
import type { EvalRunRecord, EvalRunStatus } from "@devdigest/shared";
import { shared } from "../styles";

const LOOK: Record<EvalRunStatus, { color: string; bg: string; icon: IconName }> = {
  running: { color: "var(--accent-text)", bg: "var(--accent-bg)", icon: "Clock" },
  done: { color: "var(--ok)", bg: "var(--ok-bg)", icon: "CheckCircle" },
  partial: { color: "var(--warn)", bg: "var(--warn-bg)", icon: "AlertTriangle" },
  failed: { color: "var(--crit)", bg: "var(--crit-bg)", icon: "XCircle" },
  cancelled: { color: "var(--text-secondary)", bg: "var(--bg-hover)", icon: "X" },
};
const ROOT: React.CSSProperties = {
  display: "inline-flex",
  flexDirection: "column",
  alignItems: "flex-start",
  gap: 4,
};

/** The status in words, with the reason of a run that did not end as `done`. */
export function RunStatus({ run }: { run: Pick<EvalRunRecord, "status" | "reason"> }) {
  const t = useTranslations("evalRuns");
  return (
    <span style={ROOT}>
      <Badge {...LOOK[run.status]}>{t(`status.${run.status}`)}</Badge>
      {run.reason && <span style={shared.sub}>{t(`reason.${run.reason}`)}</span>}
    </span>
  );
}
