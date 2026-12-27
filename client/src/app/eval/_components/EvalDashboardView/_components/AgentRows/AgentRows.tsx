"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Icon, SectionLabel } from "@devdigest/ui";
import type { EvalDashboard } from "@devdigest/shared";
import { MetricValue, PassedCases, RecallSparkline, RunStatus } from "@/components/eval-runs";
import { formatMoment } from "@/lib/period";
import { s } from "./styles";

const METRICS = ["recall", "precision", "citation_accuracy"] as const;

/** One row per agent. Every value is of its latest `done` run; a newer run that is not
    `done` is named next to them. */
export function AgentRows({ agents }: { agents: EvalDashboard["agents"] }) {
  const t = useTranslations("eval.dashboard");
  const runs = useTranslations("evalRuns");
  const columns = [
    t("agent"),
    t("model"),
    t("version"),
    t("time"),
    t("cases"),
    ...METRICS.map((metric) => runs(`metrics.${metric}`)),
    t("recallTrend"),
  ];

  return (
    <section>
      <SectionLabel icon="Cpu">{t("agents")}</SectionLabel>
      <div style={s.frame}>
        <table aria-label={t("agents")} style={s.table}>
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column} scope="col" style={s.head}>
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {agents.map(({ agent, cases_total, latest_done: done, newest, recall }) => (
              <tr key={agent.id}>
                <th scope="row" style={s.cell}>
                  <Link href={`/eval/${agent.id}`} style={s.name}>
                    <span title={agent.name} style={s.cut}>
                      {agent.name}
                    </span>
                    <Icon.ChevronRight size={14} aria-hidden />
                  </Link>
                  {/* Why the values are "—". */}
                  {!done && (
                    <div style={s.noValues}>
                      {cases_total === 0
                        ? t("noCases")
                        : t(newest ? "noDoneRun" : "neverRun", { count: cases_total })}
                    </div>
                  )}
                </th>
                <td className="mono" style={s.cell}>
                  {done ? (
                    <span title={done.model} style={s.cut}>
                      {done.model}
                    </span>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="tnum" style={s.cell}>
                  {done ? runs("version", { version: done.agent_version }) : "—"}
                </td>
                <td style={s.cell}>
                  {done ? formatMoment(done.ran_at) : "—"}
                  {newest && newest.status !== "done" && (
                    <div style={s.latest}>
                      <span>{t("latestRun")}</span>
                      <RunStatus run={newest} />
                    </div>
                  )}
                </td>
                <td style={s.cell}>{done ? <PassedCases run={done} /> : "—"}</td>
                {METRICS.map((metric) => (
                  <td key={metric} style={s.cell}>
                    <MetricValue value={done?.score?.[metric] ?? null} spread={done?.score?.spread?.[metric]} />
                  </td>
                ))}
                <td style={s.cell}>{recall.length > 1 ? <RecallSparkline values={recall} /> : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
