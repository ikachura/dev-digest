/* FilePanel — the "From file" tab of the Add Skill modal: drop or pick a .md or
   a .zip (with a SKILL.md); the server parses it into a preview (never writes),
   shown by ImportPreview. Saving is the modal's footer button. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { useSkillErrorMessage } from "../../../../useSkillErrorMessage";
import type { SkillMeta } from "../../../SkillFields";
import { IMPORT_ACCEPT } from "../../constants";
import type { FileDraft } from "../../hooks/useFileDraft";
import { ImportPreview } from "../ImportPreview";
import { DropZone } from "./_components/DropZone";
import { s } from "./styles";

export function FilePanel({
  draft,
  nameError,
  onMeta,
}: {
  draft: FileDraft;
  nameError: string | null;
  onMeta: (patch: Partial<SkillMeta>) => void;
}) {
  const t = useTranslations("skills");
  const errorMessage = useSkillErrorMessage();
  const { data, meta, fileName, localError, preview } = draft;
  const fileError =
    localError === "wrong_kind"
      ? t("add.wrongKind")
      : localError
        ? errorMessage(localError)
        : preview.error
          ? errorMessage(preview.error)
          : null;

  const parsed = !!(data && meta);

  return (
    <div style={s.wrap}>
      {/* Once parsed, the tab is just the skill form (ImportPreview); "Change" brings this back. */}
      {!parsed && (
        <>
          <div style={s.muted}>{t("add.hint.file")}</div>
          <DropZone
            label={t("add.fileLabel")}
            accept={IMPORT_ACCEPT}
            fileIcon={fileName?.toLowerCase().endsWith(".zip") ? "Folder" : "FileText"}
            fileName={fileName}
            invalid={!!fileError}
            onPick={(file) => void draft.pick(file)}
          />
        </>
      )}
      {preview.isPending && fileName && <div style={s.muted}>{t("import.parsing", { file: fileName })}</div>}
      {fileError && (
        <div role="alert" style={s.error}>
          {fileError}
        </div>
      )}
      {data && meta && (
        <ImportPreview
          data={data}
          meta={meta}
          nameError={nameError}
          onMeta={onMeta}
          onChange={draft.clear}
          testId="import-body-file"
        />
      )}
    </div>
  );
}
