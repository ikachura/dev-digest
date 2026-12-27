/* CaseResult — one case in one run: what was expected in the run's own copy of the case,
   and what the agent returned. Everything here is text of a model or of a user. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Markdown, SeverityBadge } from "@devdigest/ui";
import type { EvalCaseResult, EvalExpectation, EvalTrialResult } from "@devdigest/shared";
import { formatDuration, formatUsd } from "@/lib/format";
import { s } from "../../styles";

const STATE_COLOR = { passed: "var(--ok)", failed: "var(--crit)", incomplete: "var(--warn)" } as const;

const place = (at: { file: string; start_line: number; end_line: number }) =>
  `${at.file}:${at.start_line === at.end_line ? at.start_line : `${at.start_line}-${at.end_line}`}`;

export function CaseResult({ result }: { result: EvalCaseResult }) {
  const t = useTranslations("evalCase.result");
  return (
    <>
      <div style={s.resultHead}>
        <Badge color={STATE_COLOR[result.state]}>{t(`states.${result.state}`)}</Badge>
        {result.trials.length > 1 && (
          <span>{t("passedTrials", { passed: result.passed_trials, total: result.trials.length })}</span>
        )}
      </div>
      {result.trials.map((trial) => (
        <Trial key={trial.trial} trial={trial} expected={result.case.expected_output} single={result.trials.length === 1} />
      ))}
    </>
  );
}

function Trial({ trial, expected, single }: { trial: EvalTrialResult; expected: EvalExpectation[]; single: boolean }) {
  const t = useTranslations("evalCase.result");
  return (
    <div style={s.stack}>
      <div style={s.resultHead}>
        {!single && <strong>{t("trial", { number: trial.trial })}</strong>}
        {trial.status === "waiting" ? (
          <span>{t("notStarted")}</span>
        ) : (
          <span className="tnum">
            {formatDuration(trial.duration_ms)} · {formatUsd(trial.cost_usd, { estimated: trial.cost_estimated })}
            {trial.cost_incomplete && ` · ${t("costIncomplete")}`}
          </span>
        )}
      </div>
      {trial.error && <p style={s.problem}>{trial.error}</p>}
      {trial.status === "done" && (
        <>
          <div>
            <h4 style={s.listTitle}>{t("expected")}</h4>
            {expected.length === 0 ? (
              <p style={s.noticeLine}>{t("nothingExpected")}</p>
            ) : (
              <ul aria-label={t("expected")} style={s.list}>
                {expected.map((row, index) => (
                  <li key={index} style={s.item}>
                    <span className="mono">
                      {row.type} {place(row)}
                    </span>
                    {row.title && ` ${row.title}`} — <strong>{t(`outcomes.${trial.expectations[index] ?? "unknown"}`)}</strong>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h4 style={s.listTitle}>{t("returned")}</h4>
            {trial.findings.length === 0 ? (
              <p style={s.noticeLine}>{t("noFindings")}</p>
            ) : (
              <ul aria-label={t("returned")} style={s.list}>
                {trial.findings.map(({ finding, match }, index) => (
                  <li key={index} style={s.item}>
                    <SeverityBadge severity={finding.severity} /> <strong>{finding.title}</strong>{" "}
                    <span className="mono">{place(finding)}</span> — {t(`matches.${match}`)}
                    <div style={s.itemText}>
                      <Markdown>{finding.rationale}</Markdown>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {trial.dropped.length > 0 && (
            <div>
              <h4 style={s.listTitle}>{t("dropped")}</h4>
              <ul aria-label={t("dropped")} style={s.list}>
                {trial.dropped.map(({ finding, reason }, index) => (
                  <li key={index} style={s.item}>
                    <strong>{finding.title}</strong> <span className="mono">{place(finding)}</span> — {reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}
