"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalComparison, EvalRunRecord } from "@devdigest/shared";
import { formatMoment } from "@/lib/period";
import { GroundingHint } from "../GroundingHint";
import { MetricChange } from "../MetricChange";
import { MetricValue } from "../MetricValue";
import { PassedCases } from "../PassedCases";
import { RunCost } from "../RunCost";
import { RunStatus } from "../RunStatus";
import { METRICS } from "../constants";
import { formatCostChange, isIncomplete } from "../format";
import { shared } from "../styles";
import { MakeCurrent } from "./MakeCurrent";

const ROOT: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 8 };

interface Row {
  key: string;
  name: string;
  value: (run: EvalRunRecord) => React.ReactNode;
  change?: React.ReactNode;
}

/** The values of both runs and, only for comparable runs, the changes. */
export function ValuesTable({ comparison }: { comparison: EvalComparison }) {
  const t = useTranslations("evalRuns");
  const { left, right, reasons } = comparison;
  const delta = reasons.length === 0 ? comparison.delta : null;
  const sides = [left, right];

  const rows: Row[] = [
    { key: "status", name: t("table.status"), value: (run) => <RunStatus run={run} /> },
    ...METRICS.map((metric) => ({
      key: metric,
      name: t(`metrics.${metric}`),
      value: (run: EvalRunRecord) => (
        <MetricValue
          value={run.score?.[metric] ?? null}
          spread={run.score?.spread?.[metric]}
          incomplete={isIncomplete(run)}
        />
      ),
      change: delta && <MetricChange delta={delta[metric]} />,
    })),
    { key: "dropped", name: t("table.dropped"), value: (run) => run.dropped_citations },
    { key: "cases", name: t("table.cases"), value: (run) => <PassedCases run={run} /> },
    {
      key: "cost",
      name: t("table.cost"),
      value: (run) => <RunCost run={run} />,
      change: delta && <CostChange delta={delta.cost_usd} runs={[left.run, right.run]} />,
    },
    { key: "model", name: t("table.model"), value: (run) => run.model },
    {
      key: "agent_version",
      name: t("table.agent_version"),
      value: (run) => t("version", { version: run.agent_version }),
    },
    {
      key: "dataset_version",
      name: t("table.dataset_version"),
      value: (run) => (run.dataset_version === null ? "—" : t("version", { version: run.dataset_version })),
    },
    { key: "trials", name: t("table.trials"), value: (run) => run.trials },
  ];

  return (
    <section style={ROOT}>
      <div style={shared.frame}>
        <table aria-label={t("compare.values")} style={shared.table}>
          <thead>
            <tr>
              <th scope="col" style={shared.head}>
                {t("compare.value")}
              </th>
              {sides.map(({ run }, i) => (
                <th key={run.id} scope="col" style={shared.head}>
                  {t(i === 0 ? "compare.older" : "compare.newer")}
                  <div style={shared.sub}>{formatMoment(run.ran_at)}</div>
                </th>
              ))}
              {delta && (
                <th scope="col" style={shared.head}>
                  {t("compare.changeColumn")}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <th scope="row" style={shared.cell}>
                  {row.name}
                </th>
                {sides.map(({ run }) => (
                  <td key={run.id} className="tnum" style={{ ...shared.cell, ...shared.wrap }}>
                    {row.value(run)}
                  </td>
                ))}
                {delta && (
                  <td className="tnum" style={shared.cell}>
                    {row.change}
                  </td>
                )}
              </tr>
            ))}
            {sides.some((side) => side.differs_from_agent) && (
              <tr>
                <td style={shared.cell} />
                {sides.map((side) => (
                  <td key={side.run.id} style={shared.cell}>
                    {side.differs_from_agent && <MakeCurrent side={side} />}
                  </td>
                ))}
                {delta && <td style={shared.cell} />}
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <GroundingHint withName />
    </section>
  );
}

/** The sums hold only the known costs, so with an unknown part their difference says nothing. */
function CostChange({ delta, runs }: { delta: number | null; runs: EvalRunRecord[] }) {
  const t = useTranslations("evalRuns.compare");
  if (runs.some((run) => run.trials_without_cost > 0)) {
    return (
      <>
        —<div style={shared.sub}>{t("costNotKnown")}</div>
      </>
    );
  }
  return delta === null ? "—" : formatCostChange(delta, runs.some((run) => run.cost_estimated));
}
