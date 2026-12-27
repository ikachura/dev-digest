/* LaunchDialog — trials per case, the number of reviews and the estimated cost, for one
   agent or for several. The start is paid, so this is also its confirmation. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ConfirmDialog } from "@/components/confirm-dialog";
import type { EvalTrials } from "@/lib/hooks/eval-runs";
import { formatUsd } from "@/lib/format";
import { refusalOf } from "../launch-error";
import { shared } from "../styles";
import { useReturnFocus } from "../useReturnFocus";
import { launchTotals, type LaunchTarget } from "./totals";
import { s } from "./styles";

const TRIALS: readonly EvalTrials[] = [1, 3, 5];
const DEFAULT_TRIALS: EvalTrials = 3;

interface LaunchDialogProps {
  /** Only agents that will be started: with cases, and enabled when there are several. */
  targets: LaunchTarget[];
  /** Sends the launch. When it resolves the dialog closes, when it rejects it shows why. */
  onStart: (trials: EvalTrials) => Promise<unknown>;
  onClose: () => void;
}

export function LaunchDialog({ targets, onStart, onClose }: LaunchDialogProps) {
  const t = useTranslations("evalRuns");
  const [trials, setTrials] = React.useState<EvalTrials>(DEFAULT_TRIALS);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const hintId = React.useId();
  const groupName = React.useId();
  useReturnFocus();

  const totals = launchTotals(targets, trials);
  const single = targets.length === 1 ? targets[0] : undefined;

  const start = async () => {
    setPending(true);
    setError(null);
    try {
      await onStart(trials);
    } catch (err) {
      const refusal = refusalOf(err);
      const message = err instanceof Error ? err.message : String(err);
      setError(refusal ? t(`refusal.${refusal}`) : t("launch.error", { message }));
      setPending(false);
      return;
    }
    onClose();
  };

  return (
    <ConfirmDialog
      title={single ? t("launch.titleOne", { name: single.name }) : t("launch.titleMany", { count: targets.length })}
      confirmLabel={t(pending ? "launch.starting" : "launch.start")}
      pending={pending}
      error={error}
      onConfirm={() => void start()}
      onCancel={onClose}
      body={
        <div style={s.body}>
          <fieldset aria-describedby={hintId} disabled={pending} style={s.fieldset}>
            <legend style={s.legend}>{t("launch.trials")}</legend>
            <div style={s.options}>
              {TRIALS.map((n) => (
                <label key={n} style={s.option}>
                  <input type="radio" name={groupName} value={n} checked={trials === n} onChange={() => setTrials(n)} />
                  {n}
                </label>
              ))}
            </div>
            <p id={hintId} style={shared.note}>
              {t("launch.trialsHint")}
            </p>
          </fieldset>
          <dl aria-live="polite" style={s.totals}>
            {!single && (
              <div style={s.row}>
                <dt>{t("launch.agents")}</dt>
                <dd style={s.value}>{targets.map((target) => target.name).join(", ")}</dd>
              </div>
            )}
            <div style={s.row}>
              <dt>{t("launch.cases")}</dt>
              <dd style={s.value}>{totals.cases}</dd>
            </div>
            <div style={s.row}>
              <dt>{t("launch.reviews")}</dt>
              <dd style={s.value}>{totals.reviews}</dd>
            </div>
            <div style={s.row}>
              <dt>{t("launch.cost")}</dt>
              <dd style={s.value}>
                {totals.cost === null
                  ? t("launch.noEstimate")
                  : formatUsd(totals.cost, { estimated: totals.estimated })}
                {totals.cost !== null && totals.withoutEstimate > 0 && (
                  <div style={shared.sub}>{t("launch.partOfCost", { count: totals.withoutEstimate })}</div>
                )}
              </dd>
            </div>
          </dl>
        </div>
      }
    />
  );
}
