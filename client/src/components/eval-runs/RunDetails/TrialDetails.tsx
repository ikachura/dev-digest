"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalExpectation, EvalTrialResult } from "@devdigest/shared";
import { CostValue } from "@/components/agent-metrics";
import { formatDuration } from "@/lib/format";
import { formatPlace } from "../format";
import { shared } from "../styles";
import { FindingItem } from "./FindingItem";
import type { AddExpectation } from "./types";
import { WORD_COLOR, s } from "./styles";

interface TrialDetailsProps {
  trial: EvalTrialResult;
  /** Of the snapshot, in the order of `trial.expectations`. */
  expectations: EvalExpectation[];
  isRunning: boolean;
  onAdd?: (place: Parameters<AddExpectation>[1]) => void;
}

/** One review of the case: what was found, missed and wrongly flagged. */
export function TrialDetails({ trial, expectations, isRunning, onAdd }: TrialDetailsProps) {
  const t = useTranslations("evalRuns");
  const state =
    trial.status === "failed"
      ? "error"
      : trial.status === "waiting"
        ? isRunning
          ? "waiting"
          : "notStarted"
        : trial.passed
          ? "passed"
          : "failed";
  const name = t("details.trial", { number: trial.trial });
  return (
    <section aria-label={name} style={s.trial}>
      <h5 style={s.label}>
        {name}: {t(`details.trialState.${state}`)}
        {trial.status !== "waiting" && (
          <span style={s.trialFacts}>
            {formatDuration(trial.duration_ms)} · <CostValue value={trial.cost_usd} estimated={trial.cost_estimated} />
            {trial.cost_incomplete && ` (${t("details.costIncomplete")})`}
          </span>
        )}
      </h5>
      {trial.error && <p style={s.error}>{trial.error}</p>}
      {trial.status === "done" && (
        <>
          {expectations.length > 0 && (
            <ol aria-label={t("details.expectations")} style={s.list}>
              {expectations.map((expectation, i) => {
                const word = trial.expectations[i];
                return (
                  <li key={i}>
                    <span className="mono">{formatPlace(expectation)}</span>{" "}
                    {word && <strong style={{ color: WORD_COLOR[word] }}>{t(`details.word.${word}`)}</strong>}
                  </li>
                );
              })}
            </ol>
          )}
          <div style={shared.sub}>{t("details.findings")}</div>
          {trial.findings.length === 0 ? (
            <p style={s.text}>{t("details.noFindings")}</p>
          ) : (
            <ul aria-label={t("details.findings")} style={s.findings}>
              {trial.findings.map((kept, i) => (
                <FindingItem
                  key={i}
                  finding={kept.finding}
                  match={kept.match}
                  onAdd={kept.match === "unlabelled" ? onAdd : undefined}
                />
              ))}
            </ul>
          )}
          {trial.dropped.length > 0 && (
            <>
              <div style={shared.sub}>{t("details.dropped")}</div>
              <ul aria-label={t("details.dropped")} style={s.findings}>
                {trial.dropped.map(({ finding, reason }, i) => (
                  <FindingItem key={i} finding={finding} reason={reason} />
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
