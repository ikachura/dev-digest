/* ContextVersionBar — the commit the documents are listed from (short SHA and
   date) with Refresh, which moves the local clone to the latest commit. The
   progress is shared by every bar of the same repo (see useRefreshContext). */
"use client";

import React from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";
import type { ContextVersion } from "@devdigest/shared";
import { useRefreshContext } from "../../../lib/hooks/project-context";
import { useToast } from "../../../lib/toast";
import { s } from "./styles";

const SHORT_SHA_LENGTH = 7;

export function ContextVersionBar({ repoId, version }: { repoId: string; version: ContextVersion | null }) {
  const t = useTranslations("context.version");
  const format = useFormatter();
  const toast = useToast();
  const { refresh, isRefreshing } = useRefreshContext(repoId, {
    onError: (err) => toast.error(t("refreshError", { message: err.message })),
  });

  return (
    <div style={s.bar}>
      <Icon.GitCommit size={14} aria-hidden />
      {version ? (
        <>
          <span>{t("label")}</span>
          <code className="mono" title={version.sha} style={s.sha}>
            {version.sha.slice(0, SHORT_SHA_LENGTH)}
          </code>
          <time dateTime={version.committed_at}>
            {format.dateTime(new Date(version.committed_at), {
              dateStyle: "medium",
              timeStyle: "short",
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            })}
          </time>
        </>
      ) : (
        <span>{t("unknown")}</span>
      )}
      <Button kind="ghost" size="sm" icon="RefreshCw" loading={isRefreshing} onClick={refresh}>
        {isRefreshing ? t("refreshing") : t("refresh")}
      </Button>
    </div>
  );
}
