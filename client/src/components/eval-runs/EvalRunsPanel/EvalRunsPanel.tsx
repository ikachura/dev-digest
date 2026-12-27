/* EvalRunsPanel — the history of one agent: 20 runs at a time, the details of a run and
   the comparison of two. It renders nothing special without runs; that text belongs to
   the page. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, SectionLabel } from "@devdigest/ui";
import type { EvalAgentView } from "@devdigest/shared";
import { EvalRunTable, canCompare } from "../EvalRunTable";
import { PagedRuns } from "../PagedRuns";
import { RunComparison } from "../RunComparison";
import { RunDetails, type AddExpectation } from "../RunDetails";
import { shared } from "../styles";

const PAGE_SIZE = 20;
const ACTIONS: React.CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 };

interface EvalRunsPanelProps {
  view: EvalAgentView;
  /** Opens the form of the current case with a new row; the panel stores nothing. */
  onAddExpectation: AddExpectation;
}

type Open = { kind: "details"; runId: string } | { kind: "comparison"; older: string; newer: string };

export function EvalRunsPanel({ view, onAddExpectation }: EvalRunsPanelProps) {
  const t = useTranslations("evalRuns");
  const hintId = React.useId();
  const [shown, setShown] = React.useState(PAGE_SIZE);
  const [checked, setChecked] = React.useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = React.useState<Open | null>(null);
  const { runs } = view;

  const toggle = (runId: string) => {
    const next = new Set(checked);
    if (!next.delete(runId)) next.add(runId);
    setChecked(next);
  };
  // From the list of now: another period or agent can have other runs.
  const selected = runs.filter((run) => checked.has(run.id) && canCompare(run));
  const [newer, older] = selected;
  const openRun = open?.kind === "details" ? runs.find((run) => run.id === open.runId) : undefined;

  return (
    <section>
      <SectionLabel
        icon="History"
        right={
          <div style={ACTIONS}>
            <span id={hintId} role="status" style={shared.note}>
              {t("panel.compareHint", { count: selected.length })}
            </span>
            <Button
              size="sm"
              disabled={selected.length !== 2}
              aria-describedby={hintId}
              onClick={() => older && newer && setOpen({ kind: "comparison", older: older.id, newer: newer.id })}
            >
              {t("panel.compare")}
            </Button>
          </div>
        }
      >
        {t("table.title")}
      </SectionLabel>
      <PagedRuns
        count={Math.min(shown, runs.length)}
        hasMore={shown < runs.length}
        label={t("panel.showMore")}
        onMore={() => setShown((n) => n + PAGE_SIZE)}
      >
        <EvalRunTable
          runs={runs.slice(0, shown)}
          selection={{ ids: checked, onToggle: toggle }}
          onOpen={(runId) => setOpen({ kind: "details", runId })}
        />
      </PagedRuns>
      {openRun && (
        <RunDetails
          runId={openRun.id}
          shownStatus={openRun.status}
          onAddExpectation={onAddExpectation}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.kind === "comparison" && (
        <RunComparison a={open.older} b={open.newer} onClose={() => setOpen(null)} />
      )}
    </section>
  );
}
