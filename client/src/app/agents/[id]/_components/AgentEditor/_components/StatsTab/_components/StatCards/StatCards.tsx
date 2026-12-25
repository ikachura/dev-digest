"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { AgentStats } from "@devdigest/shared";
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
import { formatDuration } from "@/lib/format";
import { s } from "./styles";

export function StatCards({ stats }: { stats: AgentStats }) {
  const t = useTranslations("agents.stats.cards");
  const noteId = React.useId();
  const estimated = stats.estimated_cost_usd !== null;
  return (
    <div style={s.root}>
      <StatCardRow>
        <StatCard label={t("totalRuns")} value={<RunsCount metrics={stats} />}>
          <RunsLine intervals={stats.intervals} />
        </StatCard>
        <StatCard
          label={t("avgCost")}
          describedBy={noteId}
          value={<CostValue value={stats.avg_cost_usd} estimated={estimated} />}
        >
          <div style={s.total}>
            {t("totalCost")} <CostValue value={stats.total_cost_usd} estimated={estimated} />
          </div>
          <CostParts metrics={stats} />
        </StatCard>
        <StatCard label={t("avgDuration")} value={formatDuration(stats.avg_duration_ms)} />
        <StatCard label={t("acceptRate")} value={<AcceptRate metrics={stats} />} />
      </StatCardRow>
      <CostNote id={noteId} />
    </div>
  );
}
