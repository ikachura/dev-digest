/* AgentColumns — one column per agent run, side by side. A finding opens in Tabs. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { CircularScore, SEV, SeverityBadge } from "@devdigest/ui";
import type { AgentColumn, FindingRecord } from "@devdigest/shared";
import { CostValue } from "@/components/agent-metrics";
import { lineLabel } from "@/components/findings";
import { formatDuration } from "@/lib/format";
import { shared } from "../../styles";
import { useColumnLabels } from "../../useColumnLabels";
import { RunMessage } from "../RunMessage";
import { StatusBadge } from "../StatusBadge";
import { s } from "./styles";

interface AgentColumnsProps {
  columns: AgentColumn[];
  onOpenFinding: (runId: string, findingId: string) => void;
  onOpenTrace: (runId: string) => void;
}

export function AgentColumns({ columns, onOpenFinding, onOpenTrace }: AgentColumnsProps) {
  const t = useTranslations("runs");
  const { name } = useColumnLabels();
  return (
    <div style={s.scroller}>
      {columns.map((c) => (
        <section key={c.run_id} aria-label={name(c)} style={s.column}>
          <div style={s.header}>
            <div style={s.headerMain}>
              <h2 style={shared.agentName}>{name(c)}</h2>
              <div style={s.meta}>
                <StatusBadge column={c} />
                <span className="mono tnum" style={shared.numbers}>
                  {formatDuration(c.duration_ms)} · <CostValue value={c.cost_usd} estimated={c.cost_estimated} />
                </span>
              </div>
            </div>
            {c.score != null && <CircularScore score={c.score} size={36} stroke={3} />}
          </div>
          <div style={s.body}>
            <RunMessage column={c} />
            {c.findings.map((f) => (
              <FindingItem key={f.id} finding={f} onOpen={() => onOpenFinding(c.run_id, f.id)} />
            ))}
          </div>
          <div style={s.footer}>
            <button type="button" className="mono" style={shared.traceButton} onClick={() => onOpenTrace(c.run_id)}>
              {t("viewTrace")}
            </button>
            {c.status === "done" && (
              <span style={shared.numbers}>{t("column.findingsCount", { count: c.findings.length })}</span>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}

function FindingItem({ finding: f, onOpen }: { finding: FindingRecord; onOpen: () => void }) {
  const t = useTranslations("prReview.finding");
  return (
    <button type="button" onClick={onOpen} style={s.finding(SEV[f.severity].c, !!(f.accepted_at || f.dismissed_at))}>
      <span style={s.findingTop}>
        <SeverityBadge severity={f.severity} />
        {f.accepted_at && <span style={s.accepted}>{t("accepted")}</span>}
        {f.dismissed_at && <span style={shared.numbers}>{t("dismissed")}</span>}
      </span>
      <span style={s.findingTitle(!!f.dismissed_at)}>{f.title}</span>
      <span className="mono" style={s.place}>
        {f.file}:{lineLabel(f)}
      </span>
    </button>
  );
}
