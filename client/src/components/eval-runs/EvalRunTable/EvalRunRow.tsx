"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Checkbox } from "@devdigest/ui";
import type { EvalRunRecord } from "@devdigest/shared";
import { formatMoment } from "@/lib/period";
import { MetricValue } from "../MetricValue";
import { PassedCases } from "../PassedCases";
import { RunCost } from "../RunCost";
import { RunStatus } from "../RunStatus";
import { METRICS } from "../constants";
import { isIncomplete } from "../format";
import { shared } from "../styles";
import type { RunSelection } from "./EvalRunTable";
import { canCompare } from "./selectable";

const SELECT_CELL: React.CSSProperties = { ...shared.cell, position: "relative" };
const BLOCK: React.CSSProperties = { ...shared.sub, display: "block" };

interface EvalRunRowProps {
  run: EvalRunRecord;
  withAgent: boolean;
  selection?: RunSelection;
  onOpen?: (runId: string) => void;
}

export function EvalRunRow({ run, withAgent, selection, onOpen }: EvalRunRowProps) {
  const t = useTranslations("evalRuns");
  const when = formatMoment(run.ran_at);
  return (
    <tr>
      {selection && (
        <td style={SELECT_CELL}>
          <Checkbox
            checked={canCompare(run) && selection.ids.has(run.id)}
            disabled={!canCompare(run)}
            onChange={() => selection.onToggle(run.id)}
            label={<span style={shared.srOnly}>{t("table.selectRun", { when })}</span>}
          />
        </td>
      )}
      <th scope="row" style={shared.cell}>
        {when}
      </th>
      {withAgent && (
        <td style={shared.cell}>
          <span title={run.agent_name} style={shared.cut}>
            {run.agent_name}
          </span>
        </td>
      )}
      <td style={shared.cell}>
        <RunStatus run={run} />
      </td>
      <td className="mono" style={shared.cell}>
        <span title={run.model} style={shared.cut}>
          {run.model}
        </span>
      </td>
      <td className="tnum" style={shared.cell}>
        {t("version", { version: run.agent_version })}
      </td>
      <td className="tnum" style={shared.cell}>
        {run.dataset_version === null ? "—" : t("version", { version: run.dataset_version })}
      </td>
      <td className="tnum" style={shared.cell}>
        {run.trials}
        {run.status !== "done" && (
          <span style={BLOCK}>
            {t("table.finished", { finished: run.trials_finished, total: run.trials_total })}
            {run.trials_failed > 0 && `, ${t("table.failed", { count: run.trials_failed })}`}
          </span>
        )}
      </td>
      {METRICS.map((metric) => (
        <td key={metric} style={shared.cell}>
          <MetricValue
            value={run.score?.[metric] ?? null}
            spread={run.score?.spread?.[metric]}
            incomplete={isIncomplete(run)}
          />
        </td>
      ))}
      <td className="tnum" style={shared.cell}>
        {run.dropped_citations}
      </td>
      <td style={shared.cell}>
        <PassedCases run={run} />
      </td>
      <td style={shared.cell}>
        <RunCost run={run} />
      </td>
      {onOpen && (
        <td style={shared.cell}>
          <Button kind="ghost" size="sm" aria-label={t("table.openRun", { when })} onClick={() => onOpen(run.id)}>
            {t("table.open")}
          </Button>
        </td>
      )}
    </tr>
  );
}
