"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { EvalCaseResult, EvalRunRecord } from "@devdigest/shared";
import { formatPlace } from "@/lib/format";
import { shared } from "../styles";
import { Fold } from "./Fold";
import { TrialDetails } from "./TrialDetails";
import type { AddExpectation } from "./types";
import { STATE_LOOK, s } from "./styles";

interface CaseDetailsProps {
  result: EvalCaseResult;
  run: EvalRunRecord;
  onAddExpectation?: AddExpectation;
}

/** One case of the snapshot with all its trials. */
export function CaseDetails({ result, run, onAddExpectation }: CaseDetailsProps) {
  const t = useTranslations("evalRuns");
  const { case: snapshot, exists, state } = result;
  const { title, description } = snapshot.input_meta;
  // A case of a run in progress has no result yet, so "incomplete" would be wrong.
  const hasState = run.status !== "running" || state !== "incomplete";
  return (
    <article aria-label={snapshot.name} style={s.case}>
      <div style={s.caseHead}>
        <h4 style={s.caseName}>{snapshot.name}</h4>
        {hasState && (
          <Badge {...STATE_LOOK[state]}>
            {t(`details.caseState.${state}`)}{" "}
            {t("details.passedTrials", { passed: result.passed_trials, total: run.trials })}
          </Badge>
        )}
        {!exists && <span style={shared.sub}>{t("details.deleted")}</span>}
      </div>
      <Fold title={t("details.input")}>
        {title && (
          <p style={s.text}>
            {t("details.prTitle")}: {title}
          </p>
        )}
        {description && (
          <>
            <p style={s.text}>{t("details.prDescription")}:</p>
            <pre style={shared.pre}>{description}</pre>
          </>
        )}
        <pre className="mono" tabIndex={0} aria-label={t("details.diff")} style={shared.pre}>
          {snapshot.input_diff}
        </pre>
      </Fold>
      <h5 style={s.label}>{t("details.expectations")}</h5>
      {snapshot.expected_output.length === 0 ? (
        <p style={s.text}>{t("details.anyFindingIsWrong")}</p>
      ) : (
        <ol style={s.list}>
          {snapshot.expected_output.map((expectation, i) => (
            <li key={i}>
              {t(`details.type.${expectation.type}`)}{" "}
              <span className="mono">{formatPlace(expectation)}</span>
              {expectation.title && `, ${expectation.title}`}
            </li>
          ))}
        </ol>
      )}
      {result.trials.map((trial) => (
        <TrialDetails
          key={trial.trial}
          trial={trial}
          expectations={snapshot.expected_output}
          isRunning={run.status === "running"}
          onAdd={exists && onAddExpectation ? (place) => onAddExpectation(snapshot.case_id, place) : undefined}
        />
      ))}
    </article>
  );
}
