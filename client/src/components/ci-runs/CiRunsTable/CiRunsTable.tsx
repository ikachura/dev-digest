/* CiRunsTable — CI runs in the order sent (newest first), with "Show more" and the
   empty states. Unknown values are "—", never 0. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, EmptyState } from "@devdigest/ui";
import type { CiRun } from "@devdigest/shared";
import { formatDuration, formatUsd } from "@/lib/format";
import { githubPrUrl } from "@/lib/github-urls";
import { formatMoment } from "@/lib/period";
import { CiRunStatus } from "../CiRunStatus";
import { s } from "../styles";
import { isGithubUrl } from "./helpers";

const COLUMNS = ["started", "repo", "pr", "agent", "verdict", "findings", "cost", "duration", "status", "job"] as const;

interface CiRunsTableProps {
  runs: CiRun[];
  hasInstallations: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  onShowMore: () => void;
}

export function CiRunsTable({ runs, hasInstallations, hasMore, loadingMore, onShowMore }: CiRunsTableProps) {
  const t = useTranslations("ci.runs");

  if (runs.length === 0) {
    return hasInstallations ? (
      <EmptyState icon="Workflow" title={t("emptyTitle")} body={t("emptyBody")} />
    ) : (
      <EmptyState icon="Workflow" title={t("noInstallationsTitle")} body={t("noInstallationsBody")} />
    );
  }

  return (
    <>
      <div style={s.frame}>
        <table aria-label={t("title")} style={s.table}>
          <thead>
            <tr>
              {COLUMNS.map((column) => (
                <th key={column} scope="col" style={s.head}>
                  {t(`table.${column}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => (
              <tr key={run.id}>
                <td style={s.cell}>{run.ran_at ? formatMoment(run.ran_at) : "—"}</td>
                <td className="mono" style={s.cell}>
                  {run.repo}
                </td>
                <td className="mono" style={s.cell}>
                  {run.pr_number === null ? (
                    "—"
                  ) : (
                    <a href={githubPrUrl(run.repo, run.pr_number)} target="_blank" rel="noreferrer" style={s.link}>
                      {t("prNumber", { number: String(run.pr_number) })}
                    </a>
                  )}
                </td>
                <td style={s.cell}>{run.agent ?? "—"}</td>
                <td style={s.cell}>{run.verdict ? t(`verdict.${run.verdict}`) : "—"}</td>
                <td className="tnum" style={s.cell}>
                  {run.findings_count ?? "—"}
                </td>
                <td className="mono tnum" style={s.cell}>
                  {formatUsd(run.cost_usd, { estimated: run.cost_estimated })}
                </td>
                <td className="tnum" style={s.cell}>
                  {formatDuration(run.duration_ms)}
                </td>
                <td style={s.cell}>
                  <CiRunStatus status={run.status} reason={run.reason} />
                </td>
                <td style={s.cell}>
                  {isGithubUrl(run.run_url) ? (
                    <a href={run.run_url} target="_blank" rel="noreferrer" style={s.link}>
                      {t("job")}
                    </a>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {hasMore && (
        <Button kind="secondary" size="sm" style={s.more} loading={loadingMore} onClick={onShowMore}>
          {t("showMore")}
        </Button>
      )}
    </>
  );
}
