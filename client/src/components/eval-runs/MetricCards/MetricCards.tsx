/* MetricCards — the three metrics of the latest `done` run: value, change from the
   earlier comparable run, and the line of the shown runs. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalDelta, EvalRunRecord, EvalTrendPoint } from "@devdigest/shared";
import { StatCard } from "@/components/agent-metrics";
import { MetricChange } from "../MetricChange";
import { GroundingHint } from "../GroundingHint";
import { MetricValue } from "../MetricValue";
import { MetricLine } from "../RecallSparkline";
import { METRICS } from "../constants";
import { formatPercent } from "../format";
import { shared } from "../styles";

const ROW: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
  gap: 14,
};
const DETAILS: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 8 };

interface MetricCardsProps {
  /** Latest `done` run of the period; null = every value is "—". */
  current: EvalRunRecord | null;
  delta: EvalDelta | null;
  /** The `done` runs of the period, oldest first. */
  trend: EvalTrendPoint[];
}

export function MetricCards({ current, delta, trend }: MetricCardsProps) {
  const t = useTranslations("evalRuns");
  const hintId = React.useId();
  return (
    <div style={ROW}>
      {METRICS.map((metric) => {
        const name = t(`metrics.${metric}`);
        const values = trend.map((point) => point[metric]).filter((value) => value !== null);
        const isGrounding = metric === "citation_accuracy";
        return (
          <StatCard
            key={metric}
            label={name}
            describedBy={isGrounding ? hintId : undefined}
            value={<MetricValue value={current?.score?.[metric] ?? null} spread={current?.score?.spread?.[metric]} />}
          >
            <div style={DETAILS}>
              <span style={shared.note}>
                {t("change.label")}: <MetricChange delta={delta?.[metric] ?? null} />
              </span>
              <MetricLine
                values={values}
                label={t("metricTrend", { metric: name, values: values.map(formatPercent).join(", ") })}
              />
              {isGrounding && (
                <>
                  {current && <span style={shared.note}>{t("droppedCount", { count: current.dropped_citations })}</span>}
                  <GroundingHint id={hintId} />
                </>
              )}
            </div>
          </StatCard>
        );
      })}
    </div>
  );
}
