"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalTrendPoint } from "@devdigest/shared";
import { CostValue } from "@/components/agent-metrics";
import { formatMoment } from "@/lib/period";
import { METRICS } from "../constants";
import { formatPercent } from "../format";
import { s } from "./styles";

/** All values of one run; `x` = place of its point, `width` = of the chart. */
export function PointTooltip({ id, point, x, width }: { id: string; point: EvalTrendPoint; x: number; width: number }) {
  const t = useTranslations("evalRuns");
  const rows: [string, React.ReactNode][] = [
    ...METRICS.map((metric): [string, React.ReactNode] => [t(`metrics.${metric}`), formatPercent(point[metric])]),
    [t("chart.model"), point.model],
    [t("table.agent_version"), t("version", { version: point.agent_version })],
    [t("table.dataset_version"), t("version", { version: point.dataset_version })],
    [t("chart.cost"), <CostValue key="cost" value={point.cost_usd} estimated={point.cost_estimated} />],
    [t("chart.trials"), point.trials],
  ];
  return (
    <div id={id} role="tooltip" style={s.tooltip(x, width)}>
      <div style={s.tooltipTitle}>{formatMoment(point.ran_at)}</div>
      {rows.map(([name, value]) => (
        <div key={name} style={s.tooltipRow}>
          <span>{name}</span> <span style={s.tooltipValue}>{value}</span>
        </div>
      ))}
    </div>
  );
}
