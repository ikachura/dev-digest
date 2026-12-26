/* CiRunStatus — the status of a CI run as text (and why, when the API says so). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, type IconName } from "@devdigest/ui";
import type { CiRun } from "@devdigest/shared";
import { s } from "../styles";

const LOOK: Record<CiRun["status"], { color: string; bg: string; icon: IconName }> = {
  succeeded: { color: "var(--ok)", bg: "var(--ok-bg)", icon: "CheckCircle" },
  no_findings: { color: "var(--ok)", bg: "var(--ok-bg)", icon: "CheckCircle" },
  failed: { color: "var(--crit)", bg: "var(--crit-bg)", icon: "XCircle" },
  running: { color: "var(--text-secondary)", bg: "var(--bg-hover)", icon: "RefreshCw" },
  rejected: { color: "var(--crit)", bg: "var(--crit-bg)", icon: "AlertOctagon" },
};

export function CiRunStatus({ status, reason }: { status: CiRun["status"]; reason?: CiRun["reason"] }) {
  const t = useTranslations("ci.runs");
  return (
    <span style={s.status}>
      <Badge {...LOOK[status]}>{t(`status.${status}`)}</Badge>
      {reason && <span style={s.reason}>{t(`reason.${reason}`)}</span>}
    </span>
  );
}
