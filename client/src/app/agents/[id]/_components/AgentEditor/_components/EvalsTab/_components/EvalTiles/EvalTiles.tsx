"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalRunRecord } from "@devdigest/shared";
import { StatCard, StatCardRow } from "@/components/agent-metrics";
import { GroundingHint, MetricValue, PassedCases } from "@/components/eval-runs";

/** The numbers of the latest `done` run; "—" without one. */
export function EvalTiles({ current }: { current: EvalRunRecord | null }) {
  const t = useTranslations("agents.evals");
  const tRuns = useTranslations("evalRuns");
  const hintId = React.useId();
  const score = current?.score ?? null;
  return (
    <StatCardRow>
      <StatCard
        label={tRuns("metrics.recall")}
        value={<MetricValue value={score?.recall ?? null} spread={score?.spread?.recall} />}
      />
      <StatCard
        label={tRuns("metrics.precision")}
        value={<MetricValue value={score?.precision ?? null} spread={score?.spread?.precision} />}
      />
      <StatCard
        label={tRuns("metrics.citation_accuracy")}
        describedBy={hintId}
        value={<MetricValue value={score?.citation_accuracy ?? null} spread={score?.spread?.citation_accuracy} />}
      >
        {current && <div>{tRuns("droppedCount", { count: current.dropped_citations })}</div>}
        <GroundingHint id={hintId} />
      </StatCard>
      <StatCard label={t("casesPassed")} value={current ? <PassedCases run={current} /> : "—"} />
    </StatCardRow>
  );
}
