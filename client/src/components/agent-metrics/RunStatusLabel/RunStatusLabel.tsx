"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, type IconName } from "@devdigest/ui";
import type { MetricsRun } from "@devdigest/shared";

type Status = MetricsRun["status"];

const LOOK: Record<Status, { color: string; bg: string; icon: IconName }> = {
  done: { color: "var(--ok)", bg: "var(--ok-bg)", icon: "CheckCircle" },
  failed: { color: "var(--crit)", bg: "var(--crit-bg)", icon: "XCircle" },
  cancelled: { color: "var(--text-secondary)", bg: "var(--bg-hover)", icon: "X" },
};

export function RunStatusLabel({ status }: { status: Status }) {
  const t = useTranslations("agentMetrics.status");
  return <Badge {...LOOK[status]}>{t(status)}</Badge>;
}
