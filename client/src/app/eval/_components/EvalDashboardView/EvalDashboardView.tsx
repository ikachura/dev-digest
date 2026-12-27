/* /eval — every agent with the numbers of its latest done run, the runs of all agents and
   "Run all agents" (SPEC-11). It only reads saved data, so the frame syncs nothing. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, EmptyState, SectionLabel } from "@devdigest/ui";
import type { EvalDashboard } from "@devdigest/shared";
import { MetricsView } from "@/components/agent-metrics";
import { AppShell } from "@/components/app-shell";
import { EvalNotes, EvalRunTable, LaunchDialog, RunDetails, RunProgress, type LaunchTarget } from "@/components/eval-runs";
import { useCancelEvalRun, useEvalDashboard, useStartAllEvalRuns } from "@/lib/hooks/eval-runs";
import { page } from "../../styles";
import { useExpectationForm } from "../useExpectationForm";
import { AgentRows } from "./_components/AgentRows";
import { StartedRuns } from "./_components/StartedRuns";
import { MAX_RUNS, RUNS_PAGE } from "./constants";

/** The agents that "Run all agents" starts: enabled and with cases. */
const targetsOf = (data: EvalDashboard | undefined): LaunchTarget[] =>
  (data?.agents ?? [])
    .filter(({ agent, cases_total }) => agent.enabled && cases_total > 0)
    .map(({ agent, cases_total, estimate }) => ({ id: agent.id, name: agent.name, cases: cases_total, estimate }));

export function EvalDashboardView() {
  const t = useTranslations("eval");
  const hintId = React.useId();
  const [limit, setLimit] = React.useState(RUNS_PAGE);
  const query = useEvalDashboard(limit);
  const startAll = useStartAllEvalRuns();
  const cancel = useCancelEvalRun();
  const { onAddExpectation, form } = useExpectationForm();
  const [launching, setLaunching] = React.useState(false);
  const [openId, setOpenId] = React.useState<string | null>(null);

  // A larger limit is another query: if it fails, the rows of before must stay.
  const [kept, setKept] = React.useState<EvalDashboard>();
  if (query.data && !query.isPlaceholderData && query.data !== kept) setKept(query.data);
  const data = query.data ?? kept;

  const targets = targetsOf(data);
  const openRun = data?.runs.find((run) => run.id === openId);

  const showMore = (loaded: number) => {
    const next = Math.min(loaded + RUNS_PAGE, MAX_RUNS);
    if (next === limit) void query.refetch();
    setLimit(next);
  };

  const content = ({ agents, runs, has_more }: EvalDashboard) => (
    <div>
      {/* Always mounted: their live regions announce how a run ended. */}
      {agents.map(({ agent, newest }) => (
        <div key={agent.id} style={newest?.status === "running" ? page.progress : undefined}>
          <RunProgress
            run={newest}
            onCancel={(runId) => cancel.mutate(runId)}
            cancelling={cancel.isPending && cancel.variables === newest?.id}
          />
        </div>
      ))}
      <div style={page.content}>
        {startAll.data && <StartedRuns result={startAll.data} />}
        {agents.length === 0 ? <EmptyState icon="Cpu" title={t("dashboard.noAgents")} /> : <AgentRows agents={agents} />}
        <section>
          <SectionLabel icon="History">{t("dashboard.recentRuns")}</SectionLabel>
          {runs.length === 0 ? (
            <EmptyState icon="History" title={t("dashboard.noRuns")} body={t("dashboard.noRunsBody")} />
          ) : (
            <EvalRunTable runs={runs} withAgent onOpen={setOpenId} />
          )}
          {has_more && (
            <Button kind="secondary" size="sm" style={page.more} disabled={query.isPlaceholderData} onClick={() => showMore(runs.length)}>
              {t("dashboard.showMore")}
            </Button>
          )}
        </section>
        <EvalNotes />
      </div>
    </div>
  );

  return (
    <AppShell crumb={[{ label: t("title") }]} syncPulls={false}>
      <div style={page.root}>
        <div style={page.header}>
          <div style={page.headerText}>
            <h1 style={page.h1}>{t("title")}</h1>
            <p style={page.subtitle}>{t("dashboard.subtitle")}</p>
            {data && targets.length === 0 && (
              <p id={hintId} style={page.subtitle}>
                {t("dashboard.nothingToRun")}
              </p>
            )}
          </div>
          <Button
            kind="primary"
            icon="Play"
            disabled={targets.length === 0}
            aria-describedby={data && targets.length === 0 ? hintId : undefined}
            onClick={() => setLaunching(true)}
          >
            {t("dashboard.runAll")}
          </Button>
        </div>
        <MetricsView query={{ data, isError: query.isError, refetch: query.refetch }}>{content}</MetricsView>
      </div>
      {launching && (
        <LaunchDialog
          targets={targets}
          onStart={(trials) => startAll.mutateAsync({ trials })}
          onClose={() => setLaunching(false)}
        />
      )}
      {openRun && (
        <RunDetails
          runId={openRun.id}
          shownStatus={openRun.status}
          onAddExpectation={onAddExpectation}
          onClose={() => setOpenId(null)}
        />
      )}
      {form}
    </AppShell>
  );
}
