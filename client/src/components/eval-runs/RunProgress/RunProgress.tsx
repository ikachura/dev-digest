/* RunProgress — "12 of 30" and Cancel of a run in progress. For a run that has ended it
   shows nothing, but its live region still tells screen readers how it ended. So keep it
   mounted and pass `view.running ?? view.runs[0] ?? null`. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, ProgressBar } from "@devdigest/ui";
import type { EvalRunRecord } from "@devdigest/shared";
import { shared } from "../styles";
import { s } from "./styles";

interface RunProgressProps {
  run: EvalRunRecord | null;
  onCancel: (runId: string) => void;
  /** The cancel request is on its way. */
  cancelling?: boolean;
}

export function RunProgress({ run, onCancel, cancelling = false }: RunProgressProps) {
  const t = useTranslations("evalRuns");
  const ended = run ? run.trials_finished + run.trials_failed : 0;
  return (
    <div style={s.root}>
      {/* Only the status, no numbers: the text changes only when the status does. */}
      <div role="status" aria-live="polite" style={shared.srOnly}>
        {run && t("progress.announce", { agent: run.agent_name, status: t(`status.${run.status}`) })}
      </div>
      {run?.status === "running" && (
        <div style={s.box}>
          <span style={s.label}>{t("progress.running")}</span>
          <span className="tnum" style={s.count}>
            {t("progress.count", { finished: run.trials_finished, total: run.trials_total })}
          </span>
          {run.trials_failed > 0 && <span style={s.failed}>{t("progress.failed", { count: run.trials_failed })}</span>}
          <div aria-hidden style={s.bar}>
            <ProgressBar value={run.trials_total > 0 ? (ended / run.trials_total) * 100 : 0} />
          </div>
          <Button
            size="sm"
            icon="X"
            disabled={cancelling}
            aria-label={cancelling ? undefined : t("progress.cancelRun", { agent: run.agent_name })}
            onClick={() => onCancel(run.id)}
          >
            {t(cancelling ? "progress.cancelling" : "progress.cancel")}
          </Button>
        </div>
      )}
    </div>
  );
}
