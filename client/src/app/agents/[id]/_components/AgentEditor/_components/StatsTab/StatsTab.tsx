/* StatsTab — the finished runs of one agent in the chosen period (SPEC-06). It only
   reads: the period is kept in the page address. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { EmptyState } from "@devdigest/ui";
import type { AgentStats } from "@devdigest/shared";
import { MetricsView, PeriodControl } from "@/components/agent-metrics";
import { useAgentStats } from "@/lib/hooks/agent-performance";
import { usePeriod } from "@/lib/hooks/usePeriod";
import { periodSearch } from "@/lib/period";
import { CategoriesCard } from "./_components/CategoriesCard";
import { RunHistoryTable } from "./_components/RunHistoryTable";
import { SeverityChart } from "./_components/SeverityChart";
import { SkillsCard } from "./_components/SkillsCard";
import { StatCards } from "./_components/StatCards";
import { s } from "./styles";

const hasCiRuns = (stats: AgentStats) => stats.history.some((run) => run.source === "ci");

export function StatsTab({ agentId }: { agentId: string }) {
  const t = useTranslations("agents.stats");
  const { choice, setChoice } = usePeriod();
  const query = useAgentStats(agentId, choice);

  return (
    <div style={s.root}>
      <PeriodControl choice={choice} onChange={setChoice} period={query.data?.period} />
      <MetricsView query={query}>
        {(data) =>
          data.runs === 0 ? (
            <EmptyState icon="BarChart" title={t("empty")} />
          ) : (
            <div style={s.content}>
              <StatCards stats={data} />
              <SkillsCard skills={data.skills} runs={data.runs} />
              <div style={s.pair}>
                <SeverityChart intervals={data.intervals} hasCiRuns={hasCiRuns(data)} />
                <CategoriesCard categories={data.findings_by_category} hasCiRuns={hasCiRuns(data)} />
              </div>
              {/* The key starts another period at the first 20 runs again. */}
              <RunHistoryTable key={periodSearch(choice)} history={data.history} agentName={data.agent_name} />
            </div>
          )
        }
      </MetricsView>
    </div>
  );
}
