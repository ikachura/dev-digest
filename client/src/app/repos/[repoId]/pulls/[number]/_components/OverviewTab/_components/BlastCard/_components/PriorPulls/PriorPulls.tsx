/* PriorPulls — "Prior PRs touching these files": merged pull requests that changed
   the same paths. Read from GitHub by its own request: neither it nor the map waits
   for the other, and "could not read" is never shown as "none". Collapsed by default. */
"use client";

import React from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Button, Icon, MonoLink } from "@devdigest/ui";
import type { PrHistoryItem } from "@devdigest/shared";
import { usePrHistory } from "@/lib/hooks/blast";
import { githubPrUrl } from "@/lib/github-urls";
import { INITIAL_PRIOR_PULLS } from "../../constants";
import { s } from "../../styles";

interface PriorPullsProps {
  prId: string;
  repoFullName: string | null;
  headSha: string;
  ready: boolean;
}

export function PriorPulls({ prId, repoFullName, headSha, ready }: PriorPullsProps) {
  const t = useTranslations("blast.prior");
  const listId = React.useId();
  const query = usePrHistory(prId, { headSha, ready });
  const [open, setOpen] = React.useState(false);
  const [all, setAll] = React.useState(false);
  const { data } = query;

  if (query.isPending) {
    return (
      <div role="status" style={{ ...s.prior, ...s.muted }}>
        {t("loading")}
      </div>
    );
  }
  if (!data || data.unavailable) {
    return (
      <div style={{ ...s.prior, ...s.priorProblem }}>
        <span role="status" style={s.muted}>{t(data?.unavailable === "no_token" ? "noToken" : "error")}</span>
        <Button kind="ghost" size="sm" icon="RefreshCw" loading={query.isFetching} onClick={() => void query.refetch()}>
          {t("retry")}
        </Button>
      </div>
    );
  }

  const { history, truncated } = data;
  const checked = data.checked ?? 0;
  /** A cut list must not claim more than was compared. */
  const noneText = () => {
    if (!truncated) return t("none");
    return checked === 0 ? t("notCompared") : t("noneAmong", { count: checked });
  };
  if (history.length === 0) {
    return (
      <div style={s.prior}>
        <p style={s.muted}>{noneText()}</p>
      </div>
    );
  }

  const Chevron = open ? Icon.ChevronDown : Icon.ChevronRight;
  return (
    <div style={s.prior}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        style={s.priorToggle}
        onClick={() => setOpen((v) => !v)}
      >
        <Chevron size={13} aria-hidden style={s.chevron} />
        <Icon.History size={13} aria-hidden style={s.chevron} />
        <span style={s.priorTitle}>{t("title")}</span> <span className="tnum">{history.length}</span>
      </button>
      {open && (
        <div id={listId} style={s.priorBody}>
          <ul aria-label={t("title")} style={{ ...s.plainList, ...s.priorList }}>
            {(all ? history : history.slice(0, INITIAL_PRIOR_PULLS)).map((pull) => (
              <PriorPull key={pull.pr_number} pull={pull} repoFullName={repoFullName} />
            ))}
          </ul>
          {history.length > INITIAL_PRIOR_PULLS && (
            <button type="button" style={s.textButton} onClick={() => setAll((v) => !v)}>
              {all ? t("showFewer") : t("showAll", { count: history.length })}
            </button>
          )}
          {truncated && <p style={s.muted}>{t("truncated", { count: checked })}</p>}
        </div>
      )}
    </div>
  );
}

function PriorPull({ pull, repoFullName }: { pull: PrHistoryItem; repoFullName: string | null }) {
  const t = useTranslations("blast.prior");
  const format = useFormatter();
  const merged = new Date(pull.merged_at);
  const number = `#${pull.pr_number}`;
  return (
    <li>
      <div style={s.priorRow}>
        {repoFullName ? (
          <MonoLink href={githubPrUrl(repoFullName, pull.pr_number)}>
            <span style={s.srOnly}>{t("open", { number: pull.pr_number, title: pull.title })}</span>
            <span aria-hidden>{number}</span>
          </MonoLink>
        ) : (
          <span className="mono">{number}</span>
        )}
        <span style={s.priorName} title={pull.title}>
          {pull.title}
        </span>
      </div>
      <div style={s.muted}>
        {pull.author} ·{" "}
        <time dateTime={pull.merged_at}>
          {t("merged", {
            when: format.dateTime(merged, {
              dateStyle: "medium",
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            }),
          })}
        </time>{" "}
        · <span title={pull.files_overlap.join("\n")}>{t("sharedFiles", { count: pull.files_overlap.length })}</span>
      </div>
    </li>
  );
}
