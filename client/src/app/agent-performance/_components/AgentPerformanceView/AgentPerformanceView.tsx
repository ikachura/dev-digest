/* AgentPerformanceView — all agents of the workspace over one period (SPEC-06).
   It only reads saved data, so the app frame must not sync pull requests here. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { EmptyState } from "@devdigest/ui";
import type { AgentPerf } from "@devdigest/shared";
import { AppShell } from "@/components/app-shell";
import { MetricsView, PeriodControl } from "@/components/agent-metrics";
import { useAgentPerformance } from "@/lib/hooks/agent-performance";
import { usePeriod } from "@/lib/hooks/usePeriod";
import { periodSearch } from "@/lib/period";
import { AgentTable } from "../AgentTable";
import { CostBreakdown } from "../CostBreakdown";
import { SummaryCards } from "../SummaryCards";
import { s } from "./styles";

export function AgentPerformanceView() {
  const t = useTranslations("agentPerformance");
  const { choice, setChoice } = usePeriod();
  const query = useAgentPerformance(choice);

  const content = (data: AgentPerf) => {
    if (!data.has_finished_runs) {
      return <EmptyState icon="BarChart" title={t("empty.never.title")} body={t("empty.never.body")} />;
    }
    if (data.summary.runs === 0) {
      return <EmptyState icon="Calendar" title={t("empty.period.title")} body={t("empty.period.body")} />;
    }
    return (
      <>
        <SummaryCards data={data} />
        <AgentTable agents={data.agents} deleted={data.deleted_agents} search={periodSearch(choice)} />
        <CostBreakdown data={data} />
      </>
    );
  };

  return (
    <AppShell crumb={[{ label: t("title") }]} syncPulls={false}>
      <div style={s.page}>
        <div style={s.header}>
          <div style={s.headerText}>
            <h1 style={s.h1}>{t("title")}</h1>
            <p style={s.subtitle}>{t("subtitle")}</p>
          </div>
          <PeriodControl choice={choice} onChange={setChoice} period={query.data?.period} />
        </div>
        <MetricsView query={query}>{content}</MetricsView>
      </div>
    </AppShell>
  );
}
