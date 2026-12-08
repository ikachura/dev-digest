/* VersionsTab — body snapshots of a skill, newest first. "Current" sits next to
   the live version. Diff opens a line diff against the version before it;
   Restore (not on the current version) saves that version's body as a NEW
   version, so history is never rewritten and eval runs stay reproducible. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, ErrorState, Skeleton } from "@devdigest/ui";
import type { SkillVersion } from "@devdigest/shared";
import { useSkillVersions } from "../../../../../../lib/hooks/skills";
import { VersionDiffModal } from "../VersionDiffModal";
import { formatVersionDate, previousVersion } from "./helpers";
import { s } from "./styles";

export function VersionsTab({
  skillId,
  currentVersion,
  restoring,
  onRestore,
}: {
  skillId: string;
  currentVersion: number;
  /** Version number being restored right now, or null. */
  restoring: number | null;
  onRestore: (version: SkillVersion) => void;
}) {
  const t = useTranslations("skills");
  const { data, isLoading, error, refetch } = useSkillVersions(skillId);
  const [diffOf, setDiffOf] = React.useState<SkillVersion | null>(null);
  const diffBase = diffOf && data ? previousVersion(data, diffOf.version) : undefined;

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
        {data.map((v) => {
          const isCurrent = v.version === currentVersion;
          const label = t("editor.version", { version: v.version });
          return (
            <li key={v.version} style={s.row}>
              <span className="mono" style={s.version}>
                {label}
              </span>
              <span style={s.date}>{formatVersionDate(v.created_at)}</span>
              {v.restored_from != null && (
                <span className="mono" style={s.restored}>
                  {t("versions.restoredFrom", { version: v.restored_from })}
                </span>
              )}
              {isCurrent && (
                <span style={s.current}>
                  <span style={s.dot} aria-hidden />
                  {t("versions.current")}
                </span>
              )}
              <span style={s.actions}>
                <Button
                  kind="secondary"
                  size="sm"
                  onClick={() => setDiffOf(v)}
                  aria-label={t("versions.diffLabelFor", { version: v.version })}
                >
                  {t("versions.diff")}
                </Button>
                {!isCurrent && (
                  <Button
                    kind="secondary"
                    size="sm"
                    onClick={() => onRestore(v)}
                    disabled={restoring !== null}
                    aria-label={t("versions.restoreLabelFor", { version: v.version })}
                  >
                    {restoring === v.version ? t("versions.restoring") : t("versions.restore")}
                  </Button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div style={s.wrap}>
      <h2 style={s.h2}>{t("versions.title", { count: data?.length ?? 0 })}</h2>
      <p style={s.hint}>{t("versions.hint")}</p>
      {body}
      {diffOf && <VersionDiffModal from={diffBase} to={diffOf} onClose={() => setDiffOf(null)} />}
    </div>
  );
}
