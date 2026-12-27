/* RunDetails — a drawer with one run: its numbers, the configuration it was launched
   with, and what happened in each trial of each case. Everything is from the snapshot. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Drawer } from "@devdigest/ui";
import type { EvalRunStatus } from "@devdigest/shared";
import { MetricsView } from "@/components/agent-metrics";
import { useEvalRun } from "@/lib/hooks/eval-runs";
import { formatMoment } from "@/lib/period";
import { shared } from "../styles";
import { CaseDetails } from "./CaseDetails";
import { ConfigDetails } from "./ConfigDetails";
import { RunSummary } from "./RunSummary";
import type { AddExpectation } from "./types";

interface RunDetailsProps {
  runId: string;
  /** Status in a list that is itself kept up to date, see `useEvalRun`. */
  shownStatus?: EvalRunStatus;
  /** Without it unlabelled findings have no action. */
  onAddExpectation?: AddExpectation;
  onClose: () => void;
}

export function RunDetails({ runId, shownStatus, onAddExpectation, onClose }: RunDetailsProps) {
  const t = useTranslations("evalRuns");
  const query = useEvalRun(runId, shownStatus);
  const run = query.data?.run;
  return (
    <Drawer
      width={920}
      title={run ? t("details.title", { agent: run.agent_name }) : t("table.details")}
      subtitle={run && formatMoment(run.ran_at)}
      onClose={onClose}
    >
      <MetricsView query={query}>
        {(detail) => (
          <div style={shared.stack}>
            <RunSummary run={detail.run} />
            <ConfigDetails config={detail.config} />
            <section>
              <h3 style={shared.heading}>{t("details.results")}</h3>
              {detail.cases.map((result, i) => (
                <CaseDetails
                  key={`${result.case.case_id}:${i}`}
                  result={result}
                  run={detail.run}
                  onAddExpectation={onAddExpectation}
                />
              ))}
            </section>
          </div>
        )}
      </MetricsView>
    </Drawer>
  );
}
