/* SummaryCards — the four totals of the period. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { AgentPerf } from "@devdigest/shared";
import {
  AcceptRate,
  CostNote,
  CostParts,
  CostValue,
  RunsCount,
  RunsLine,
  StatCard,
  StatCardRow,
} from "@/components/agent-metrics";
import { s } from "./styles";

export function SummaryCards({ data }: { data: AgentPerf }) {
  const t = useTranslations("agentPerformance.summary");
  const noteId = React.useId();
  const { summary } = data;
  // Never a deleted agent: null when only deleted agents have runs.
  const active = data.agents.find((a) => a.agent_id === data.most_active_agent_id);

  return (
    <div style={s.root}>
      <StatCardRow>
        <StatCard label={t("totalRuns")} value={<RunsCount metrics={summary} />}>
          <RunsLine intervals={data.intervals} />
        </StatCard>
        <StatCard
          label={t("totalCost")}
          describedBy={noteId}
          value={<CostValue value={summary.total_cost_usd} estimated={summary.estimated_cost_usd !== null} />}
        >
          <CostParts metrics={summary} />
        </StatCard>
        <StatCard label={t("avgAcceptRate")} value={<AcceptRate metrics={summary} />} />
        <StatCard label={t("mostActive")} value={active ? <span style={s.name}>{active.agent_name}</span> : "—"}>
          {active && (
            <div style={s.activeDetails}>
              <RunsCount metrics={active} label={t("runs", { count: active.runs })} />
              <AcceptRate metrics={active} />
            </div>
          )}
        </StatCard>
      </StatCardRow>
      <CostNote id={noteId} />
    </div>
  );
}
