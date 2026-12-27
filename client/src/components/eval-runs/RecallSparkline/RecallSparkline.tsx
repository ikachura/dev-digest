"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { MetricLine } from "./MetricLine";
import { formatPercent } from "../format";

/** Recall of the last `done` runs of an agent, oldest first. */
export function RecallSparkline({ values }: { values: number[] }) {
  const t = useTranslations("evalRuns");
  return <MetricLine values={values} label={t("recallTrend", { values: values.map(formatPercent).join(", ") })} />;
}
