/* EvalsTab — the eval cases of one agent, the numbers of its latest `done` run and the
   history of all its runs (SPEC-11). */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Button, EmptyState, Icon } from "@devdigest/ui";
import type { EvalAgentView } from "@devdigest/shared";
import { MetricsView } from "@/components/agent-metrics";
import { EvalCaseDialog, type EvalCaseSource } from "@/components/eval-case";
import {
  CaseRunOutcome,
  EvalNotes,
  EvalRunsPanel,
  LaunchDialog,
  RunProgress,
  refusalOf,
  targetOf,
  useFollowedRun,
} from "@/components/eval-runs";
import { useRunEvalCase } from "@/lib/hooks/eval-cases";
import { useAgentEvals, useCancelEvalRun, useStartEvalRun } from "@/lib/hooks/eval-runs";
import { CaseList } from "./_components/CaseList";
import { DeleteCaseDialog, type CaseToDelete } from "./_components/DeleteCaseDialog";
import { EvalTiles } from "./_components/EvalTiles";
import { s } from "./styles";

export function EvalsTab({ agentId }: { agentId: string }) {
  // Null = all runs: the tab has no period.
  const query = useAgentEvals(agentId, null);
  return (
    <div style={s.root}>
      <MetricsView query={query}>{(view) => <EvalsContent agentId={agentId} view={view} />}</MetricsView>
    </div>
  );
}

function EvalsContent({ agentId, view }: { agentId: string; view: EvalAgentView }) {
  const t = useTranslations("agents.evals");
  const tRuns = useTranslations("evalRuns");
  const busyId = React.useId();
  const [form, setForm] = React.useState<EvalCaseSource | null>(null);
  const [launching, setLaunching] = React.useState(false);
  const [deleting, setDeleting] = React.useState<CaseToDelete | null>(null);
  const headingRef = React.useRef<HTMLHeadingElement>(null);
  const start = useStartEvalRun();
  const cancel = useCancelEvalRun();
  const runCase = useRunEvalCase();
  // `isPending` follows a moment after the click, too late for a double click.
  const [startingCase, setStartingCase] = React.useState(false);

  const { run, endedCaseRun, followCaseRun } = useFollowedRun(view);

  const { cases } = view;
  const busy = run?.status === "running";
  const refusal = refusalOf(runCase.error);

  // A refusal is about the past as soon as a run is in progress, also one of another tab.
  const { reset: forgetRefusal } = runCase;
  React.useEffect(() => {
    if (busy) forgetRefusal();
  }, [busy, forgetRefusal]);

  return (
    <>
      <div style={s.actions}>
        <Button
          kind="primary"
          size="sm"
          icon="Play"
          disabled={busy || cases.length === 0}
          aria-describedby={busy ? busyId : undefined}
          onClick={() => setLaunching(true)}
        >
          {t("runAll")}
        </Button>
        <Button size="sm" icon="Plus" onClick={() => setForm({ kind: "new", agentId })}>
          {t("newCase")}
        </Button>
        <Link href={`/eval/${agentId}`} style={s.link}>
          {t("dashboard")}
          <Icon.ArrowRight size={13} />
        </Link>
        {view.config_changed && (
          <Badge icon="AlertTriangle" color="var(--warn)" bg="var(--warn-bg)">
            {t("configChanged")}
          </Badge>
        )}
      </div>
      <EvalNotes />

      {/* Stays mounted: its live region tells how the run ended. */}
      <RunProgress
        run={run}
        cancelling={cancel.isPending}
        onCancel={(runId) => cancel.mutate(runId)}
      />
      {busy && (
        <p id={busyId} style={s.note}>
          {t("busy")}
        </p>
      )}

      <EvalTiles current={view.current} />

      <section>
        <h2 ref={headingRef} tabIndex={-1} style={s.heading}>
          {t("casesHeading", { passed: view.cases_passed, total: cases.length })}
        </h2>
        {endedCaseRun && (
          <div style={s.outcome}>
            <CaseRunOutcome detail={endedCaseRun} />
          </div>
        )}
        {runCase.error && (
          <div role="alert" style={s.error}>
            {refusal ? tRuns(`refusal.${refusal}`) : t("runError", { message: runCase.error.message })}
          </div>
        )}
        {cases.length === 0 ? (
          <EmptyState icon="FlaskConical" title={t("noCases")} body={t("noCasesBody")} />
        ) : (
          <CaseList
            cases={cases}
            runBusy={busy || startingCase}
            runDescribedBy={busy ? busyId : undefined}
            onRun={(caseId) => {
              setStartingCase(true);
              runCase.mutate(caseId, {
                onSuccess: ({ run_id }) => followCaseRun(run_id),
                onSettled: () => setStartingCase(false),
              });
            }}
            onEdit={(caseId) => setForm({ kind: "case", caseId })}
            onDelete={setDeleting}
          />
        )}
      </section>

      {view.has_runs ? (
        <EvalRunsPanel view={view} onAddExpectation={(caseId, add) => setForm({ kind: "case", caseId, add })} />
      ) : (
        cases.length > 0 && <EmptyState icon="History" title={t("noRuns")} />
      )}

      {form && <EvalCaseDialog source={form} onClose={() => setForm(null)} />}
      {launching && (
        <LaunchDialog
          targets={[targetOf(view)]}
          onStart={(trials) => {
            forgetRefusal();
            return start.mutateAsync({ agentId, trials });
          }}
          onClose={() => setLaunching(false)}
        />
      )}
      {deleting && (
        <DeleteCaseDialog
          target={deleting}
          onClose={() => setDeleting(null)}
          // The row and its buttons are gone: the focus goes to the list.
          onDeleted={() => {
            setDeleting(null);
            headingRef.current?.focus();
          }}
        />
      )}
    </>
  );
}
