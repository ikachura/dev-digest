/* VersionsTab — body snapshots of a skill, newest first; "Current" on the
   skill's live version. List only (Diff / Restore come later). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, ErrorState, Skeleton } from "@devdigest/ui";
import { useSkillVersions } from "../../../../../../lib/hooks/skills";
import { formatVersionDate } from "./helpers";
import { s } from "./styles";

export function VersionsTab({ skillId, currentVersion }: { skillId: string; currentVersion: number }) {
  const t = useTranslations("skills");
  const { data, isLoading, error, refetch } = useSkillVersions(skillId);

  let body: React.ReactNode;
  if (error && !data) {
    body = <ErrorState title={t("versions.loadError")} body={error.message} onRetry={() => refetch()} />;
  } else if (isLoading || !data) {
    body = (
      <div style={s.list}>
        <Skeleton height={40} />
        <Skeleton height={40} />
      </div>
    );
  } else if (data.length === 0) {
    body = <p style={s.hint}>{t("versions.empty")}</p>;
  } else {
    body = (
      <ul style={s.list} aria-label={t("versions.listLabel")}>
        {data.map((v) => (
          <li key={v.version} style={s.row}>
            <span className="mono" style={s.version}>
              {t("editor.version", { version: v.version })}
            </span>
            <span style={s.date}>{formatVersionDate(v.created_at)}</span>
            {v.version === currentVersion && (
              <Badge color="var(--accent-text)" bg="var(--accent-bg)" style={s.current}>
                {t("versions.current")}
              </Badge>
            )}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div style={s.wrap}>
      <h2 style={s.h2}>{t("versions.title", { count: data?.length ?? 0 })}</h2>
      <p style={s.hint}>{t("versions.hint")}</p>
      {body}
    </div>
  );
}
