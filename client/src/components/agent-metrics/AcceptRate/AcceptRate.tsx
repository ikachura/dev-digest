"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { AgentRunMetrics } from "@devdigest/shared";
import { SMALL_SAMPLE_MIN } from "../constants";
import { s } from "./styles";

interface AcceptRateProps {
  metrics: Pick<AgentRunMetrics, "accepted" | "decisions" | "accept_rate">;
}

/** "78% · 7 of 9", marked when it is from few decisions; "—" and "no decisions" without any. */
export function AcceptRate({ metrics }: AcceptRateProps) {
  const t = useTranslations("agentMetrics.acceptRate");
  const { accepted, decisions, accept_rate: rate } = metrics;
  if (rate === null) {
    return (
      <span style={s.root}>
        <span>
          — <span style={s.counts}>{t("none")}</span>
        </span>
      </span>
    );
  }
  return (
    <span style={s.root}>
      <span className="tnum">
        {Math.round(rate * 100)}% <span style={s.counts}>· {t("counts", { accepted, decisions })}</span>
      </span>
      {decisions < SMALL_SAMPLE_MIN && (
        <Badge color="var(--warn)" bg="var(--warn-bg)" style={s.mark}>
          {t("smallSample")}
        </Badge>
      )}
    </span>
  );
}
