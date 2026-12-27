"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { EvalRunRecord } from "@devdigest/shared";
import { formatDuration } from "@/lib/format";
import { GroundingHint } from "../GroundingHint";
import { MetricValue } from "../MetricValue";
import { PassedCases } from "../PassedCases";
import { RunCost } from "../RunCost";
import { RunStatus } from "../RunStatus";
import { METRICS } from "../constants";
import { isIncomplete } from "../format";
import { s } from "./styles";

/** Status, numbers and versions of the run. */
export function RunSummary({ run }: { run: EvalRunRecord }) {
  const t = useTranslations("evalRuns");
  const facts: [string, React.ReactNode][] = [
    ...METRICS.map((metric): [string, React.ReactNode] => [
      t(`metrics.${metric}`),
      <MetricValue
        key={metric}
        value={run.score?.[metric] ?? null}
        spread={run.score?.spread?.[metric]}
        incomplete={isIncomplete(run)}
      />,
    ]),
    [t("table.dropped"), run.dropped_citations],
    [t("table.cases"), <PassedCases key="cases" run={run} />],
    [t("table.cost"), <RunCost key="cost" run={run} />],
    [t("details.duration"), formatDuration(run.duration_ms)],
    [t("table.agent_version"), t("version", { version: run.agent_version })],
    [t("table.dataset_version"), run.dataset_version === null ? "—" : t("version", { version: run.dataset_version })],
    [t("table.trials"), run.trials],
  ];
  return (
    <section>
      <RunStatus run={run} />
      {run.error && <p style={s.error}>{run.error}</p>}
      {run.status === "running" && <p style={s.text}>{t("details.readAtEnd")}</p>}
      <dl style={s.facts}>
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt style={s.factName}>{name}</dt>
            <dd className="tnum" style={s.factValue}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <GroundingHint withName />
    </section>
  );
}
