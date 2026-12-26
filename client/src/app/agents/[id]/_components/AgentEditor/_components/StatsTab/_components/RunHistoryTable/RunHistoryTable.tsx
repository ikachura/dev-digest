/* RunHistoryTable — the runs of the period, newest first, from the loaded list. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, SectionLabel } from "@devdigest/ui";
import type { AgentStats } from "@devdigest/shared";
import { CostValue, RunStatusLabel } from "@/components/agent-metrics";
import { formatMoment } from "@/lib/period";
import { RunDrawer } from "../RunDrawer";
import { COLUMNS, PAGE_SIZE } from "./constants";
import { formatTokens } from "./helpers";
import { s } from "./styles";

export function RunHistoryTable({ history, agentName }: { history: AgentStats["history"]; agentName: string }) {
  const t = useTranslations("agents.stats.history");
  const [shown, setShown] = React.useState(PAGE_SIZE);
  const [openId, setOpenId] = React.useState<string | null>(null);
  const openRun = history.find((run) => run.run_id === openId);

  return (
    <section>
      <SectionLabel icon="History">{t("title")}</SectionLabel>
      <div style={s.frame}>
        <table aria-label={t("title")} style={s.table}>
          <thead>
            <tr>
              {COLUMNS.map((column) => (
                <th key={column} scope="col" style={s.head}>
                  {t(column)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {history.slice(0, shown).map((run) => {
              const when = formatMoment(run.started_at);
              return (
                <tr key={run.run_id}>
                  <td style={s.cell}>{when}</td>
                  <td style={s.cell}>
                    <RunStatusLabel status={run.status} />
                  </td>
                  <td className="mono" style={s.cell}>
                    {run.pr_number === null ? "—" : t("prNumber", { number: String(run.pr_number) })}
                  </td>
                  <td className="mono tnum" style={s.cell}>
                    {formatTokens(run)}
                  </td>
                  <td className="mono" style={s.cell}>
                    <CostValue value={run.cost_usd} estimated={run.cost_estimated} />
                  </td>
                  <td className="tnum" style={s.cell}>
                    {run.findings_count}
                  </td>
                  <td style={s.cell}>{t(`sources.${run.source}`)}</td>
                  <td style={s.cell}>
                    <Button
                      kind="ghost"
                      size="sm"
                      aria-label={t("viewTraceOf", { when })}
                      onClick={() => setOpenId(run.run_id)}
                    >
                      {t("viewTrace")}
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {shown < history.length && (
        <Button kind="secondary" size="sm" style={s.more} onClick={() => setShown((n) => n + PAGE_SIZE)}>
          {t("showMore")}
        </Button>
      )}
      {openRun && <RunDrawer run={openRun} agentName={agentName} onClose={() => setOpenId(null)} />}
    </section>
  );
}
