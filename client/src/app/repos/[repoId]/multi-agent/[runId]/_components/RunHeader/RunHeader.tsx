/* RunHeader — the PR, the numbers and the reviewed commit of a run, and the view switch. */
"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";
import type { MultiAgentRun } from "@devdigest/shared";
import { CostValue } from "@/components/agent-metrics";
import { formatDuration } from "@/lib/format";
import { VIEWS, type View } from "../../constants";
import { configureHref } from "../../helpers";
import { s } from "./styles";

interface RunHeaderProps {
  run: MultiAgentRun;
  view: View;
  onView: (view: View) => void;
}

export function RunHeader({ run, view, onView }: RunHeaderProps) {
  const t = useTranslations("runs.page");
  const router = useRouter();
  const ended = !run.columns.some((c) => c.status === "running");

  return (
    <header style={s.root}>
      <div style={s.row}>
        <Button icon="Settings" size="sm" onClick={() => router.push(configureHref(run))}>
          {t("configure")}
        </Button>
        <h1 style={s.h1}>{t("title")}</h1>
        <span style={s.muted}>{t("agents", { count: run.columns.length })}</span>
        <div role="group" aria-label={t("view.label")} style={s.views}>
          {VIEWS.map((v) => (
            <Button
              key={v}
              kind="tertiary"
              size="sm"
              active={v === view}
              aria-pressed={v === view}
              onClick={() => onView(v)}
            >
              {t(`view.${v}`)}
            </Button>
          ))}
        </div>
      </div>
      <div style={s.row}>
        <Link href={`/repos/${run.repo_id}/pulls/${run.pr_number}`} style={s.pr}>
          <span className="mono" style={s.muted}>
            #{run.pr_number}
          </span>{" "}
          {run.pr_title}
        </Link>
        <span className="tnum" style={s.totals}>
          <Icon.Cpu size={13} style={s.totalsIcon} />
          {t("totalTime", { duration: formatDuration(run.total_duration_ms) })}
          {" · "}
          <CostValue value={run.total_cost_usd} estimated={run.total_cost_estimated} />
          {run.runs_without_cost > 0 && ` · ${t("unknownCost", { count: run.runs_without_cost })}`}
        </span>
      </div>
      <div style={s.notes}>
        {ended && (
          <span>{run.commit_sha ? t("commit", { sha: run.commit_sha.slice(0, 7) }) : t("commitUnknown")}</span>
        )}
        {ended && run.pr_changed && <span style={s.changed}>{t("prChanged")}</span>}
        <span style={s.intentCost}>{t("intentCost")}</span>
      </div>
    </header>
  );
}
