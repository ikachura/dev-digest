"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { formatPercent } from "../format";
import { shared } from "../styles";

const ROOT: React.CSSProperties = { display: "inline-flex", flexDirection: "column", gap: 2 };
const INCOMPLETE: React.CSSProperties = { ...shared.sub, color: "var(--warn)" };

interface MetricValueProps {
  /** Fraction from 0 to 1; null = no value, shown as "—". */
  value: number | null;
  /** Lowest and highest value over the trial rounds; none for a run with 1 trial. */
  spread?: [number, number] | null;
  /** The value is from a `partial` run. */
  incomplete?: boolean;
}

/** "83.3%" with its spread below, and a mark when it is from an incomplete run. */
export function MetricValue({ value, spread, incomplete = false }: MetricValueProps) {
  const t = useTranslations("evalRuns");
  return (
    <span className="tnum" style={ROOT}>
      <span>{formatPercent(value)}</span>
      {spread && (
        <span title={t("spreadLabel")} style={shared.sub}>
          {t("spread", { lowest: formatPercent(spread[0]), highest: formatPercent(spread[1]) })}
        </span>
      )}
      {incomplete && value !== null && <span style={INCOMPLETE}>{t("incomplete")}</span>}
    </span>
  );
}
