/* ImportPreview — what an imported skill would be, shared by the "From file"
   and "Import from URL" tabs: a red alert when the body trips the injection
   check (else the yellow trust note), where it came from (with "Change" to go
   back to the import controls, which the panels hide once parsed), the editable name /
   description / type, parse warnings, ignored archive files and the rendered body. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon, Markdown } from "@devdigest/ui";
import type { SkillImportPreview } from "@devdigest/shared";
import { InjectionAlert } from "../../../InjectionAlert";
import { SkillFields, type SkillMeta } from "../../../SkillFields";
import { s } from "./styles";

export function ImportPreview({
  data,
  meta,
  nameError,
  onMeta,
  onChange,
  testId,
}: {
  data: SkillImportPreview;
  meta: SkillMeta;
  nameError: string | null;
  onMeta: (patch: Partial<SkillMeta>) => void;
  /** Drop the parsed result and show the import controls again. */
  onChange: () => void;
  testId: string;
}) {
  const t = useTranslations("skills");
  const ignoredTitle = t("import.ignoredTitle", { count: data.ignored_files.length });
  return (
    <>
      {/* The import controls are gone once parsed: only the source and a way back. */}
      <div style={s.sourceRow}>
        <span style={s.source} className="mono" title={data.source_file}>
          {t("import.sourceFile", { file: data.source_file })}
        </span>
        <Button kind="ghost" size="sm" icon="RefreshCw" onClick={onChange}>
          {t("import.change")}
        </Button>
      </div>
      {data.injection_flags.length > 0 ? (
        <InjectionAlert flags={data.injection_flags} context="import" />
      ) : (
        <div style={s.trust} role="note">
          <Icon.AlertTriangle size={15} style={s.trustIcon} aria-hidden />
          <span>{t("import.trustNote")}</span>
        </div>
      )}
      {/* Same rhythm as the Manual tab: each block ends with a 20px gap. */}
      <div>
        <SkillFields value={meta} onChange={onMeta} nameError={nameError} />
        {data.warnings.length > 0 && (
          <div style={s.section}>
            <div style={s.sectionTitle}>{t("import.warnings")}</div>
            <ul style={s.list}>
              {data.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </div>
        )}
        {data.ignored_files.length > 0 && (
          <div style={s.section}>
            <div style={s.sectionTitle}>{ignoredTitle}</div>
            <ul style={s.list} aria-label={ignoredTitle}>
              {data.ignored_files.map((f) => (
                <li key={f} className="mono">
                  {f}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div style={s.section}>
          <div style={s.sectionTitle}>{t("import.bodyTitle")}</div>
          <div className="dd-skill-md" style={s.bodyBox} data-testid={testId}>
            <Markdown>{data.body}</Markdown>
          </div>
        </div>
      </div>
    </>
  );
}
