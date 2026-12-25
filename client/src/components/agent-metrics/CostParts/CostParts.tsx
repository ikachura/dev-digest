/* CostParts — what a total cost is made of: billed, estimated, runs without a cost. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { AgentRunMetrics } from "@devdigest/shared";
import { CostValue } from "../CostValue";
import { shared } from "../styles";
import { s } from "./styles";

interface CostPartsProps {
  metrics: Pick<AgentRunMetrics, "billed_cost_usd" | "estimated_cost_usd" | "runs_without_cost">;
}

export function CostParts({ metrics }: CostPartsProps) {
  const t = useTranslations("agentMetrics.cost");
  return (
    <div>
      <dl style={s.list}>
        <div style={s.row}>
          <dt>{t("billed")}</dt>
          <dd style={s.value}>
            <CostValue value={metrics.billed_cost_usd} estimated={false} />
          </dd>
        </div>
        <div style={s.row}>
          <dt>{t("estimated")}</dt>
          <dd style={s.value}>
            <CostValue value={metrics.estimated_cost_usd} estimated />
          </dd>
        </div>
        <div style={s.row}>
          <dt>{t("unknown")}</dt>
          <dd className="tnum" style={s.value}>
            {metrics.runs_without_cost}
          </dd>
        </div>
      </dl>
      <p style={{ ...shared.note, ...s.explanation }}>{t("explanation")}</p>
    </div>
  );
}
