/* InstallationRow — one exported repository: versions and one status
   (replaced, waiting for the first run, or the last run). */
"use client";

import React from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Badge, Icon } from "@devdigest/ui";
import type { CiInstallation } from "@devdigest/shared";
import { CiRunStatus } from "@/components/ci-runs";
import { isGithubUrl } from "@/lib/github-urls";
import { s } from "./styles";

export function InstallationRow({ installation }: { installation: CiInstallation }) {
  const t = useTranslations("ci.tab");
  const format = useFormatter();
  const { repo, agent_version, last_accepted_version, replaced_by, last_run, pr_url, update_available } = installation;

  return (
    <div role="group" aria-label={repo} style={s.row}>
      <Icon.GitBranch size={15} style={s.icon} />
      <span className="mono" style={s.repo}>
        {repo}
      </span>
      <span style={s.muted}>{t("exportedVersion", { version: agent_version })}</span>
      <span style={s.muted}>
        {last_accepted_version === null ? t("noResult") : t("resultVersion", { version: last_accepted_version })}
      </span>
      {update_available && (
        <Badge color="var(--accent)" icon="RefreshCw">
          {t("updateAvailable")}
        </Badge>
      )}
      <span style={s.spacer} />
      <Badge icon="Workflow">{t("target")}</Badge>
      {replaced_by !== null ? (
        <Badge>{t("replacedBy", { agent: replaced_by })}</Badge>
      ) : last_run === null ? (
        <>
          <Badge>{t("waiting")}</Badge>
          {isGithubUrl(pr_url) && (
            <a href={pr_url} target="_blank" rel="noreferrer" style={s.link}>
              {t("exportPr")}
            </a>
          )}
        </>
      ) : (
        <>
          <CiRunStatus status={last_run.status} />
          {last_run.ran_at && (
            <span style={s.muted}>{format.relativeTime(new Date(last_run.ran_at), new Date())}</span>
          )}
        </>
      )}
    </div>
  );
}
