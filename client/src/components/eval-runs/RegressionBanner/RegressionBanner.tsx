"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalAlert } from "@devdigest/shared";
import { s } from "./styles";

/** What became worse in the latest run. It says what was measured and names no cause. */
export function RegressionBanner({ alert }: { alert: EvalAlert }) {
  const t = useTranslations("evalRuns");
  const titleId = React.useId();
  return (
    <section aria-labelledby={titleId} style={s.root}>
      <h2 id={titleId} style={s.title}>
        {t("alert.title")}
      </h2>
      <ul style={s.list}>
        {alert.metrics.map(({ metric, points }) => (
          <li key={metric}>{t("alert.metric", { metric: t(`metrics.${metric}`), points: points.toFixed(1) })}</li>
        ))}
      </ul>
      <p style={s.text}>{t("alert.versions", { from: alert.from_version, to: alert.to_version })}</p>
      {alert.cases.length > 0 && (
        <>
          <p style={s.text}>{t("alert.cases")}</p>
          <ul style={s.cases}>
            {/* Two cases can have the same name; the list has no state. */}
            {alert.cases.map((name, i) => (
              <li key={i}>{name}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
