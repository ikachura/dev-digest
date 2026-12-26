/* SeverityChart — one stacked bar per interval; the same numbers are in a hidden table. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Card, SectionLabel } from "@devdigest/ui";
import type { MetricsInterval } from "@devdigest/shared";
import { formatPeriod } from "@/lib/period";
import { SEVERITIES } from "./constants";
import { s } from "./styles";

const totalOf = (i: MetricsInterval) => i.critical + i.warning + i.suggestion;

export function SeverityChart({
  intervals,
  hasCiRuns,
}: {
  intervals: MetricsInterval[];
  /** The studio has only the number of findings of a CI run, not their severities. */
  hasCiRuns: boolean;
}) {
  const t = useTranslations("agents.stats");
  const tm = useTranslations("agentMetrics");
  const max = Math.max(0, ...intervals.map(totalOf));
  return (
    <Card>
      <SectionLabel icon="BarChart">{t("severity.title")}</SectionLabel>
      {max === 0 ? (
        !hasCiRuns && <p style={s.note}>{t("noFindings")}</p>
      ) : (
        <div style={s.root}>
          <div aria-hidden style={s.bars}>
            {intervals.map((interval) => (
              <div key={interval.start} data-testid="severity-bar" title={formatPeriod(interval)} style={s.bar}>
                {SEVERITIES.map(
                  ({ key, color }) =>
                    interval[key] > 0 && <div key={key} style={s.segment(interval[key] / max, color)} />,
                )}
              </div>
            ))}
          </div>
          <ul aria-hidden style={s.legend}>
            {SEVERITIES.map(({ key, color }) => (
              <li key={key} style={s.legendItem}>
                <span style={s.swatch(color)} />
                {t(`severity.${key}`)}
              </li>
            ))}
          </ul>
          <div style={s.srOnly}>
            <table>
              <caption>{t("severity.caption")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("severity.interval")}</th>
                  {SEVERITIES.map(({ key }) => (
                    <th key={key} scope="col">
                      {t(`severity.${key}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {intervals.map((interval) => (
                  <tr key={interval.start}>
                    <th scope="row">{formatPeriod(interval)}</th>
                    {SEVERITIES.map(({ key }) => (
                      <td key={key}>{interval[key]}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {hasCiRuns && <p style={{ ...s.note, marginTop: 12 }}>{tm("ciFindings")}</p>}
    </Card>
  );
}
