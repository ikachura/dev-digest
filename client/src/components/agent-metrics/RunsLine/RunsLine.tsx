"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Sparkline } from "@devdigest/ui";
import type { MetricsInterval } from "@devdigest/shared";
import { formatPeriod } from "@/lib/period";
import { shared } from "../styles";

const ROOT: React.CSSProperties = { position: "relative" };
const LINE_WIDTH = 118; // fits the narrowest card of a StatCardRow
const MIN_POINTS = 2; // one point makes no line

/** Line of the runs per interval, with the same values as text for screen readers. */
export function RunsLine({ intervals }: { intervals: MetricsInterval[] }) {
  const t = useTranslations("agentMetrics.runs");
  return (
    <div style={ROOT}>
      {intervals.length >= MIN_POINTS && (
        <div aria-hidden>
          <Sparkline data={intervals.map((i) => i.runs)} w={LINE_WIDTH} h={28} />
        </div>
      )}
      <ul aria-label={t("perInterval")} style={shared.srOnly}>
        {intervals.map((i) => (
          <li key={i.start}>{t("interval", { period: formatPeriod(i), count: i.runs })}</li>
        ))}
      </ul>
    </div>
  );
}
