/* /eval/:agentId — one agent over a period: cards, banner, trend and runs (SPEC-11). */
"use client";

import React from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, EmptyState, SelectInput } from "@devdigest/ui";
import type { EvalAgentView } from "@devdigest/shared";
import { MetricsView, PeriodControl } from "@/components/agent-metrics";
import { AppShell } from "@/components/app-shell";
import {
  CaseRunOutcome,
  EvalNotes,
  EvalRunsPanel,
  LaunchDialog,
  MetricCards,
  RegressionBanner,
  RunProgress,
  TrendChart,
  targetOf,
  useFollowedRun,
} from "@/components/eval-runs";
import { useAgents } from "@/lib/hooks/agents";
import { useAgentEvals, useCancelEvalRun, useStartEvalRun } from "@/lib/hooks/eval-runs";
import { usePeriod } from "@/lib/hooks/usePeriod";
import { ApiError } from "@/lib/api";
import { page } from "../../../styles";
import { useExpectationForm } from "../../../_components/useExpectationForm";

const SELECTOR: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 4, fontSize: 12, minWidth: 200 };

export function AgentEvalView() {
  const { agentId } = useParams<{ agentId: string }>();
  // Keyed: nothing open or selected belongs to the next agent.
  return <AgentEval key={agentId} agentId={agentId} />;
}

function AgentEval({ agentId }: { agentId: string }) {
  const t = useTranslations("eval");
  const router = useRouter();
  const search = useSearchParams().toString();
  const { choice, setChoice } = usePeriod();
  const query = useAgentEvals(agentId, choice);
  const agents = useAgents();
  const start = useStartEvalRun();
  const cancel = useCancelEvalRun();
  const { onAddExpectation, form } = useExpectationForm();
  const [launching, setLaunching] = React.useState(false);

  const { data } = query;
  const { run, endedCaseRun } = useFollowedRun(data);
  const busy = run?.status === "running";
  const busyId = React.useId();
  const name = data?.agent.name ?? agents.data?.find((agent) => agent.id === agentId)?.name;
  const crumb = [{ label: t("title"), href: "/eval" }, ...(name ? [{ label: name }] : [])];

  if (!data && query.error instanceof ApiError && query.error.status === 404) {
    return (
      <AppShell crumb={crumb} syncPulls={false}>
        <EmptyState
          icon="Cpu"
          title={t("agent.notFound")}
          body={
            <>
              {t("agent.notFoundBody")}{" "}
              <Link href="/eval" style={page.link}>
                {t("agent.backToDashboard")}
              </Link>
            </>
          }
        />
      </AppShell>
    );
  }

  const content = (view: EvalAgentView) => {
    const hasCases = view.cases.length > 0;
    return (
      <div>
        <div style={busy ? page.progress : undefined}>
          <RunProgress
            run={run}
            onCancel={(runId) => cancel.mutate(runId)}
            cancelling={cancel.isPending && cancel.variables === run?.id}
          />
        </div>
        <div style={page.content}>
          {endedCaseRun && <CaseRunOutcome detail={endedCaseRun} />}
          {!hasCases && (
            <EmptyState
              icon="FlaskConical"
              title={t("agent.noCases")}
              body={
                <>
                  {t("agent.noCasesBody")}{" "}
                  <Link href={`/agents/${agentId}?tab=evals`} style={page.link}>
                    {t("agent.toCases")}
                  </Link>
                </>
              }
            />
          )}
          {hasCases && !view.has_runs && (
            <EmptyState icon="History" title={t("agent.noRuns")} body={t("agent.noRunsBody")} />
          )}
          {view.has_runs && view.runs.length === 0 && (
            <EmptyState icon="Calendar" title={t("agent.noRunsInPeriod")} body={t("agent.noRunsInPeriodBody")} />
          )}
          {view.runs.length > 0 && (
            <>
              <MetricCards current={view.current} delta={view.delta} trend={view.trend} />
              {view.alert && <RegressionBanner alert={view.alert} />}
              <TrendChart points={view.trend} />
              <EvalRunsPanel view={view} onAddExpectation={onAddExpectation} />
            </>
          )}
          <EvalNotes />
        </div>
      </div>
    );
  };

  return (
    <AppShell crumb={crumb} syncPulls={false}>
      <div style={page.root}>
        <Link href="/eval" style={page.link}>
          {t("agent.allAgents")}
        </Link>
        <div style={page.header}>
          <div style={page.headerText}>
            <h1 style={page.h1}>{name ?? t("title")}</h1>
            {data && (
              <p style={page.subtitle}>{t("agent.summary", { cases: data.cases.length, runs: data.runs.length })}</p>
            )}
            {busy && (
              <p id={busyId} style={page.subtitle}>
                {t("agent.busy")}
              </p>
            )}
          </div>
          <div style={page.actions}>
            <label style={SELECTOR}>
              {t("agent.select")}
              <SelectInput
                mono={false}
                value={agentId}
                options={(agents.data ?? []).map((agent) => ({ value: agent.id, label: agent.name }))}
                onChange={(id) => router.push(`/eval/${id}${search ? `?${search}` : ""}`)}
              />
            </label>
            <Button
              kind="primary"
              icon="Play"
              disabled={!data || data.cases.length === 0 || busy}
              aria-describedby={busy ? busyId : undefined}
              onClick={() => setLaunching(true)}
            >
              {t("agent.run")}
            </Button>
          </div>
        </div>
        <PeriodControl choice={choice} onChange={setChoice} period={data?.period} />
        <MetricsView query={query}>{content}</MetricsView>
      </div>
      {launching && data && (
        <LaunchDialog
          targets={[targetOf(data)]}
          onStart={(trials) => start.mutateAsync({ agentId, trials })}
          onClose={() => setLaunching(false)}
        />
      )}
      {form}
    </AppShell>
  );
}
