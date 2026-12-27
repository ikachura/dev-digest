/* RunProgress — "12 of 30" and Cancel of a run in progress. For a run that has ended it
   shows nothing, but its live region still tells screen readers how it ended. So keep it
   mounted and pass the run of `useFollowedRun(view)`. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ProgressBar } from "@devdigest/ui";
import type { EvalRunRecord } from "@devdigest/shared";
import { BusyButton } from "../BusyButton";
import { shared } from "../styles";
import { FOCUS_FALLBACK } from "../useReturnFocus";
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
  const running = run?.status === "running";

  // The Cancel button leaves the page with the end of the run. If it had the focus, this block takes it.
  const rootRef = React.useRef<HTMLDivElement>(null);
  const cancelHadFocus = React.useRef(false);
  React.useEffect(() => {
    if (running || !cancelHadFocus.current) return;
    cancelHadFocus.current = false;
    if (document.activeElement === document.body) rootRef.current?.focus({ preventScroll: true });
  }, [running]);

  return (
    <div ref={rootRef} tabIndex={-1} style={s.root} {...{ [FOCUS_FALLBACK]: "" }}>
      {/* Only the status, no numbers: the text changes only when the status does. */}
      <div role="status" aria-live="polite" style={shared.srOnly}>
        {run && t("progress.announce", { agent: run.agent_name, status: t(`status.${run.status}`) })}
      </div>
      {running && (
        <div style={s.box}>
          <span style={s.label}>{t("progress.running")}</span>
          <span className="tnum" style={s.count}>
            {t("progress.count", { finished: run.trials_finished, total: run.trials_total })}
          </span>
          {run.trials_failed > 0 && <span style={s.failed}>{t("progress.failed", { count: run.trials_failed })}</span>}
          <div aria-hidden style={s.bar}>
            <ProgressBar value={run.trials_total > 0 ? (ended / run.trials_total) * 100 : 0} />
          </div>
          <BusyButton
            size="sm"
            icon="X"
            busy={cancelling}
            aria-label={cancelling ? undefined : t("progress.cancelRun", { agent: run.agent_name })}
            onFocus={() => (cancelHadFocus.current = true)}
            onBlur={() => (cancelHadFocus.current = false)}
            onClick={() => onCancel(run.id)}
          >
            {t(cancelling ? "progress.cancelling" : "progress.cancel")}
          </BusyButton>
        </div>
      )}
    </div>
  );
}
