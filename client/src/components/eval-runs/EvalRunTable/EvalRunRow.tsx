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

const CELL: React.CSSProperties = { ...shared.cell, padding: "8px 8px" };
const SELECT_CELL: React.CSSProperties = { ...CELL, position: "relative" };
const TIME: React.CSSProperties = { ...CELL, minWidth: 80, whiteSpace: "normal" };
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
      <th scope="row" style={TIME}>
        {when}
      </th>
      {withAgent && (
        <td style={CELL}>
          <span title={run.agent_name} style={shared.cut}>
            {run.agent_name}
          </span>
        </td>
      )}
      <td style={CELL}>
        <RunStatus run={run} />
      </td>
      {METRICS.map((metric) => (
        <td key={metric} style={CELL}>
          <MetricValue
            value={run.score?.[metric] ?? null}
            spread={run.score?.spread?.[metric]}
            incomplete={isIncomplete(run)}
          />
        </td>
      ))}
      <td className="tnum" style={CELL}>
        {run.dropped_citations}
      </td>
      <td style={CELL}>
        <PassedCases run={run} />
      </td>
      <td style={CELL}>
        <RunCost run={run} />
      </td>
      {onOpen && (
        <td style={CELL}>
          <Button kind="ghost" size="sm" aria-label={t("table.openRun", { when })} onClick={() => onOpen(run.id)}>
            {t("table.open")}
          </Button>
        </td>
      )}
      <td className="tnum" style={CELL}>
        {run.trials}
        {run.status !== "done" && (
          <span style={BLOCK}>
            {t("table.finished", { finished: run.trials_finished, total: run.trials_total })}
            {run.trials_failed > 0 && `, ${t("table.failed", { count: run.trials_failed })}`}
          </span>
        )}
      </td>
      <td className="tnum" style={CELL}>
        {t("version", { version: run.agent_version })}
      </td>
      <td className="tnum" style={CELL}>
        {run.dataset_version === null ? "—" : t("version", { version: run.dataset_version })}
      </td>
      <td className="mono" style={CELL}>
        <span title={run.model} style={shared.cut}>
          {run.model}
        </span>
      </td>
    </tr>
  );
}
