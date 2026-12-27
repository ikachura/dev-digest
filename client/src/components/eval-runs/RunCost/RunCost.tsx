"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalRunRecord } from "@devdigest/shared";
import { CostValue } from "@/components/agent-metrics";
import { shared } from "../styles";

const ROOT: React.CSSProperties = { display: "inline-flex", flexDirection: "column", gap: 2 };

/** The known cost of a run, with the number of trials whose cost is not known. */
export function RunCost({ run }: { run: Pick<EvalRunRecord, "cost_usd" | "cost_estimated" | "trials_without_cost"> }) {
  const t = useTranslations("evalRuns");
  return (
    <span style={ROOT}>
      <CostValue value={run.cost_usd} estimated={run.cost_estimated} />
      {run.trials_without_cost > 0 && (
        <span style={shared.sub}>{t("withoutCost", { count: run.trials_without_cost })}</span>
      )}
    </span>
  );
}
