/* RecentRuns — the last runs of one table row, newest first. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { MetricsRun } from "@devdigest/shared";
import { CostValue, RunStatusLabel } from "@/components/agent-metrics";
import { formatDuration } from "@/lib/format";
import { formatMoment } from "@/lib/period";
import { s } from "./styles";

export function RecentRuns({ runs }: { runs: MetricsRun[] }) {
  const t = useTranslations("agentPerformance.table");
  const title = t("recent", { count: runs.length });
  return (
    <div>
      <div style={s.title}>{title}</div>
      <ul aria-label={title} style={s.list}>
        {runs.map((run) => (
          <li key={run.run_id} style={s.item}>
            <span style={s.when}>{formatMoment(run.started_at)}</span>
            <RunStatusLabel status={run.status} />
            <span className="tnum">{formatDuration(run.duration_ms)}</span>
            <CostValue value={run.cost_usd} estimated={run.cost_estimated} />
          </li>
        ))}
      </ul>
    </div>
  );
}
