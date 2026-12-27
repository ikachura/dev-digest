/* RunPanel — under the form: the run started here, else the last saved result (AC-17, AC-19). */
"use client";

import React from "react";
import { useFormatter, useTranslations } from "next-intl";
import type { EvalCaseView, EvalRunDetail } from "@devdigest/shared";
import { isNotFound } from "@/lib/hooks/eval-runs";
import { s } from "../../styles";
import { CaseResult } from "../CaseResult";

interface RunPanelProps {
  /** The run started in this form. */
  runId: string | null;
  detail: EvalRunDetail | undefined;
  error: Error | null;
  lastResult: EvalCaseView["last_result"];
}

export function RunPanel({ runId, detail, error, lastResult }: RunPanelProps) {
  const t = useTranslations("evalCase.run");
  const format = useFormatter();
  const ended = !!detail && detail.run.status !== "running";

  // The form is longer than the window: without this a run would start and end out of sight.
  const currentRef = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    if (!runId) return;
    // The fields can be changed during the run: the field someone types in must not move away.
    if (ended && document.activeElement?.matches("input, textarea, select")) return;
    currentRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [runId, ended]);

  if (!runId) {
    if (!lastResult) return null;
    return (
      <section aria-label={t("last")} style={s.result}>
        <div style={s.resultHead}>
          <h3 style={s.sectionTitle}>{t("last")}</h3>
          <span>{format.relativeTime(new Date(lastResult.ran_at), new Date())}</span>
          {lastResult.changed && <strong>{t("changed")}</strong>}
        </div>
        <CaseResult result={lastResult.result} />
      </section>
    );
  }

  const run = detail?.run;
  const gone = isNotFound(error);
  const result = ended ? detail?.cases[0] : undefined;

  return (
    <section ref={currentRef} aria-label={t("current")} style={s.result}>
      <div style={s.resultHead}>
        <h3 style={s.sectionTitle}>{t("current")}</h3>
        <span role="status">{gone ? t("gone") : t(`statuses.${run?.status ?? "running"}`)}</span>
      </div>
      {error && !gone && !ended && <p style={s.problem}>{t("notRead")}</p>}
      {ended && run?.reason && <p style={s.problem}>{t(`reasons.${run.reason}`)}</p>}
      {ended && run?.error && <p style={s.problem}>{run.error}</p>}
      {result && !gone && <CaseResult result={result} />}
    </section>
  );
}
