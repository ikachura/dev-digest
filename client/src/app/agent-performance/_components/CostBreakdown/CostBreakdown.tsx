/* CostBreakdown — the total cost split by agent and by model. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Card, SectionLabel } from "@devdigest/ui";
import type { AgentPerf } from "@devdigest/shared";
import { CostValue, DonutList } from "@/components/agent-metrics";
import { costByAgent, costByModel } from "./helpers";
import { s } from "./styles";

export function CostBreakdown({ data }: { data: AgentPerf }) {
  const t = useTranslations("agentPerformance");
  const parts = [
    { title: t("cost.byAgent"), label: t("cost.byAgentLabel"), items: costByAgent(data, t("table.deletedAgents")) },
    { title: t("cost.byModel"), label: t("cost.byModelLabel"), items: costByModel(data, t("cost.unknownModel")) },
  ];
  return (
    <section aria-label={t("cost.title")}>
      <SectionLabel icon="DollarSign">{t("cost.title")}</SectionLabel>
      <div style={s.row}>
        {parts.map((part) => (
          <Card key={part.title} style={s.card}>
            <h2 style={s.title}>{part.title}</h2>
            <DonutList
              label={part.label}
              items={part.items.map((item) => ({
                ...item,
                display: <CostValue value={item.value} estimated={item.estimated} />,
              }))}
            />
          </Card>
        ))}
      </div>
    </section>
  );
}
