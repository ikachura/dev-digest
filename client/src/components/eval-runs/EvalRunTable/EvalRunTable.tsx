/* EvalRunTable — full runs, newest first. Paging belongs to the caller; the checkboxes
   and the "Open" buttons appear only when the caller handles them. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalRunRecord } from "@devdigest/shared";
import { GroundingHint } from "../GroundingHint";
import { METRICS } from "../constants";
import { shared } from "../styles";
import { EvalRunRow } from "./EvalRunRow";

const ROOT: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 8 };

const HEAD: React.CSSProperties = {
  ...shared.head,
  position: "relative",
  padding: "9px 8px",
  verticalAlign: "bottom",
  whiteSpace: "normal",
};

export interface RunSelection {
  ids: ReadonlySet<string>;
  onToggle: (runId: string) => void;
}

interface EvalRunTableProps {
  runs: EvalRunRecord[];
  /** Shows whose run it is: for lists with several agents. */
  withAgent?: boolean;
  selection?: RunSelection;
  onOpen?: (runId: string) => void;
}

export function EvalRunTable({ runs, withAgent = false, selection, onOpen }: EvalRunTableProps) {
  const t = useTranslations("evalRuns");
  const hintId = React.useId();
  const columns = [
    ...(selection ? (["select"] as const) : []),
    "time" as const,
    ...(withAgent ? (["agent"] as const) : []),
    // The results before what is long: at 1280 px they are visible without scrolling.
    "status" as const,
    ...METRICS,
    ...(["dropped", "cases", "cost"] as const),
    ...(onOpen ? (["details"] as const) : []),
    ...(["trials", "agent_version", "dataset_version", "model"] as const),
  ];

  return (
    <div style={ROOT}>
      <div style={shared.frame}>
        <table aria-label={t("table.title")} style={shared.table}>
          <thead>
            <tr>
              {columns.map((column) =>
                column === "recall" || column === "precision" || column === "citation_accuracy" ? (
                  <th
                    key={column}
                    scope="col"
                    title={column === "citation_accuracy" ? t("groundingHint") : undefined}
                    aria-describedby={column === "citation_accuracy" ? hintId : undefined}
                    style={HEAD}
                  >
                    {t(`metrics.${column}`)}
                  </th>
                ) : (
                  <th key={column} scope="col" style={HEAD}>
                    {column === "select" ? (
                      <span style={shared.srOnly}>{t("table.select")}</span>
                    ) : (
                      t(`table.${column}`)
                    )}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => (
              <EvalRunRow key={run.id} run={run} withAgent={withAgent} selection={selection} onOpen={onOpen} />
            ))}
          </tbody>
        </table>
      </div>
      <GroundingHint id={hintId} withName />
    </div>
  );
}
