/* PeriodControl — 1 day / 30 days / Custom. The dates of a custom range are a draft
   until Apply; below the control stands the period of the shown data. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { MetricsPeriod } from "@devdigest/shared";
import { MAX_RANGE_DAYS, checkRange, dayOf, daysOfPeriod, formatPeriod, type PeriodChoice } from "@/lib/period";
import { shared } from "../styles";
import { s } from "./styles";

interface PeriodControlProps {
  choice: PeriodChoice;
  onChange: (choice: PeriodChoice) => void;
  /** Period of the shown data, from the API answer; nothing is shown without it. */
  period?: MetricsPeriod | null;
}

export function PeriodControl({ choice, onChange, period }: PeriodControlProps) {
  const t = useTranslations("agentMetrics.period");
  const problemId = React.useId();
  // Null: nothing edited since the last choice.
  const [draft, setDraft] = React.useState<{ from: string; to: string } | null>(null);
  const range = draft ?? (choice.kind === "custom" ? { from: choice.from, to: choice.to } : null);
  const problem = range && checkRange(range.from, range.to);

  const choose = (next: PeriodChoice) => {
    setDraft(null);
    onChange(next);
  };
  const toggleCustom = () => {
    if (choice.kind === "custom") return;
    setDraft(draft ? null : period ? daysOfPeriod(period) : { from: "", to: "" });
  };
  const apply = (e: React.FormEvent) => {
    e.preventDefault();
    if (range && !problem) choose({ kind: "custom", ...range });
  };

  return (
    <div style={s.root}>
      <div role="group" aria-label={t("label")} style={s.buttons}>
        {(["1d", "30d"] as const).map((kind) => (
          <Button
            key={kind}
            kind="tertiary"
            size="sm"
            active={choice.kind === kind}
            aria-pressed={choice.kind === kind}
            onClick={() => choose({ kind })}
          >
            {t(kind)}
          </Button>
        ))}
        <Button
          kind="tertiary"
          size="sm"
          icon="Calendar"
          active={choice.kind === "custom"}
          aria-pressed={choice.kind === "custom"}
          aria-expanded={!!range}
          onClick={toggleCustom}
        >
          {t("custom")}
        </Button>
      </div>
      {range && (
        <form noValidate onSubmit={apply} style={s.form}>
          {(["from", "to"] as const).map((edge) => (
            <label key={edge} style={s.field}>
              {t(edge)}
              <input
                type="date"
                value={range[edge]}
                max={dayOf(new Date())}
                aria-invalid={!!problem}
                aria-describedby={problemId}
                onChange={(e) => setDraft({ ...range, [edge]: e.target.value })}
                style={s.input}
              />
            </label>
          ))}
          <Button type="submit" size="sm" disabled={!!problem}>
            {t("apply")}
          </Button>
          <span id={problemId} role="status" style={s.problem}>
            {problem && t(`problem.${problem}`, { max: MAX_RANGE_DAYS })}
          </span>
        </form>
      )}
      {period && <div style={shared.note}>{t("shown", { period: formatPeriod(period) })}</div>}
    </div>
  );
}
