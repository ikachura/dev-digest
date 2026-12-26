"use client";

import { useTranslations } from "next-intl";
import type { AgentColumn } from "@devdigest/shared";

/** The texts for the agent and the status of a column, the same everywhere on the page. */
export function useColumnLabels() {
  const t = useTranslations("runs.column");
  const tStatus = useTranslations("agentMetrics.status");
  return {
    name: (c: AgentColumn) => c.agent_name ?? t("deletedAgent"),
    status: (c: AgentColumn) => (c.status === "running" ? t("running") : tStatus(c.status)),
  };
}
