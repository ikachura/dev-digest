"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { formatPoints } from "../format";

/** Change of a metric, where more is better: "+5.0 points"; null = "—". The sign says what the colour says. */
export function MetricChange({ delta }: { delta: number | null }) {
  const t = useTranslations("evalRuns");
  if (delta === null) return <span>—</span>;
  const points = formatPoints(delta);
  const color = points.startsWith("+") ? "var(--ok)" : points.startsWith("−") ? "var(--crit)" : "inherit";
  return (
    <span className="tnum" style={{ color, fontWeight: 600 }}>
      {t("points", { value: points })}
    </span>
  );
}
