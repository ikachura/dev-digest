/* AgentTabs — one agent at a time: its summary and its findings with all details. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { CircularScore, Tabs } from "@devdigest/ui";
import type { AgentColumn } from "@devdigest/shared";
import { CostValue } from "@/components/agent-metrics";
import { EvalCaseDialog, type EvalCaseSource } from "@/components/eval-case";
import { FindingCard } from "@/components/findings";
import { formatDuration } from "@/lib/format";
import { useFindingCases } from "@/lib/hooks/eval-cases";
import { useFindingAction } from "@/lib/hooks/reviews";
import { shared } from "../../styles";
import { useColumnLabels } from "../../useColumnLabels";
import { RunMessage } from "../RunMessage";
import { StatusBadge } from "../StatusBadge";
import { s } from "./styles";

interface AgentTabsProps {
  columns: AgentColumn[];
  active: AgentColumn;
  onAgent: (runId: string) => void;
  /** The finding clicked in Columns: expanded, scrolled to and focused. */
  openFindingId: string | null;
  onOpenTrace: (runId: string) => void;
  prId: string;
  repoFullName: string | null;
  /** The reviewed commit; without it the findings do not link to GitHub. */
  commitSha: string | null;
}

/** The clicked button is gone with the Columns view, so the focus moves to the finding. */
function showFinding(node: HTMLDivElement | null) {
  node?.scrollIntoView({ block: "center" });
  node?.querySelector("button")?.focus({ preventScroll: true });
}

export function AgentTabs({
  columns,
  active,
  onAgent,
  openFindingId,
  onOpenTrace,
  prId,
  repoFullName,
  commitSha,
}: AgentTabsProps) {
  const t = useTranslations("runs");
  const { name, status } = useColumnLabels();
  const action = useFindingAction();
  const evalCases = useFindingCases(prId);
  const [evalSource, setEvalSource] = React.useState<EvalCaseSource | null>(null);

  const openEvalCase = (findingId: string) => {
    const caseId = evalCases.data?.get(findingId);
    setEvalSource(caseId ? { kind: "case", caseId } : { kind: "finding", findingId });
  };

  return (
    <div>
      <div role="group" aria-label={t("tabs.label")} style={s.tabs}>
        <Tabs
          pad="0"
          value={active.run_id}
          onChange={onAgent}
          tabs={columns.map((c) => ({
            key: c.run_id,
            label: c.status === "done" ? name(c) : `${name(c)} · ${status(c)}`,
            count: c.score ?? undefined,
          }))}
        />
      </div>
      <section aria-label={name(active)} style={s.panel}>
        <div style={s.summary}>
          {active.score != null && <CircularScore score={active.score} />}
          <div style={s.summaryMain}>
            <div style={s.nameRow}>
              <h2 style={shared.agentName}>{name(active)}</h2>
              <StatusBadge column={active} />
            </div>
            {active.status === "done" && (
              <p style={s.summaryText}>{active.summary || t("tabs.noSummary")}</p>
            )}
          </div>
          <div style={s.summarySide}>
            <button
              type="button"
              className="mono"
              style={shared.traceButton}
              onClick={() => onOpenTrace(active.run_id)}
            >
              {t("viewTrace")}
            </button>
            <span className="mono tnum" style={shared.numbers}>
              {formatDuration(active.duration_ms)} ·{" "}
              <CostValue value={active.cost_usd} estimated={active.cost_estimated} />
            </span>
          </div>
        </div>
        <RunMessage column={active} />
        {active.findings.map((f, i) => (
          <div key={f.id} ref={f.id === openFindingId ? showFinding : undefined}>
            <FindingCard
              f={f}
              focused={f.id === openFindingId}
              defaultExpanded={openFindingId ? f.id === openFindingId : i === 0}
              pending={action.isPending}
              repoFullName={repoFullName}
              headSha={commitSha}
              evalCase={{
                caseId: evalCases.data?.get(f.id) ?? null,
                onOpen: () => openEvalCase(f.id),
              }}
              onAction={(kind) => action.mutate({ findingId: f.id, action: kind, prId })}
            />
          </div>
        ))}
      </section>
      {evalSource && <EvalCaseDialog source={evalSource} onClose={() => setEvalSource(null)} />}
    </div>
  );
}
