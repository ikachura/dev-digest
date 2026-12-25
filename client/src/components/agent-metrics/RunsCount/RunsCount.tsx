"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { AgentRunMetrics } from "@devdigest/shared";

const FAILED: React.CSSProperties = { fontSize: 12, fontWeight: 500, letterSpacing: 0, color: "var(--crit)" };

/** Number of runs, with the failed ones next to it when there are any. */
export function RunsCount({ metrics }: { metrics: Pick<AgentRunMetrics, "runs" | "failed_runs"> }) {
  const t = useTranslations("agentMetrics.runs");
  return (
    <span className="tnum">
      {metrics.runs}
      {metrics.failed_runs > 0 && (
        <>
          {" "}
          <span style={FAILED}>{t("failed", { count: metrics.failed_runs })}</span>
        </>
      )}
    </span>
  );
}
