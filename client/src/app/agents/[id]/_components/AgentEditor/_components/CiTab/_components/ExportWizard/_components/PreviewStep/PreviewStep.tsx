/* PreviewStep — every file of the export; only the workflow can be edited. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon, Textarea } from "@devdigest/ui";
import type { CiExportPreview } from "@devdigest/shared";
import { isWorkflowTooLarge } from "../../helpers";
import { s } from "../../styles";

export function PreviewStep({
  preview,
  workflow,
  onWorkflow,
  update,
}: {
  preview: CiExportPreview;
  /** The text edited by hand; null = generated. */
  workflow: string | null;
  onWorkflow: (workflow: string | null) => void;
  /** An update of an installation: its earlier manual edits are lost. */
  update: boolean;
}) {
  const t = useTranslations("ciExport.preview");
  const tWizard = useTranslations("ciExport");
  const { files, runner } = preview;
  const [path, setPath] = React.useState(() => files.find((f) => f.editable)?.path);
  const file = files.find((f) => f.path === path) ?? files[0];

  return (
    <div style={s.column}>
      {update && (
        <div role="note" style={s.warning}>
          {t("manualEdits")}
        </div>
      )}
      <div style={s.files}>
        <div style={s.fileList}>
          <div style={s.fileListTitle}>{t("files")}</div>
          <ul aria-label={t("files")} style={s.list}>
            {files.map((f) => (
              <li key={f.path}>
                <button
                  type="button"
                  className="mono"
                  aria-pressed={f === file}
                  onClick={() => setPath(f.path)}
                  style={s.file(f === file)}
                >
                  <Icon.FileText size={14} style={s.fileIcon} />
                  {f.path}
                </button>
              </li>
            ))}
            {runner && (
              <li className="mono" title={t("runner")} style={s.file(false)}>
                <Icon.File size={14} style={s.fileIcon} />
                <span>
                  {runner.path} · {t("size", { size: Math.ceil(runner.size / 1024) })}
                </span>
              </li>
            )}
          </ul>
        </div>
        {file && (
          <div style={s.content}>
            <div style={s.contentHead}>
              <span className="mono">{file.path}</span>
              {file.editable && (
                <span style={s.cardSide}>
                  <Badge icon="Edit">{t(workflow === null ? "editable" : "edited")}</Badge>
                </span>
              )}
            </div>
            {file.editable ? (
              <div style={s.editor}>
                <Textarea
                  mono
                  rows={16}
                  aria-label={file.path}
                  value={workflow ?? file.contents}
                  onChange={(text) => onWorkflow(text === file.contents ? null : text)}
                />
              </div>
            ) : file.contents === "" ? (
              <p style={{ ...s.text, padding: 14 }}>{t("emptyFile")}</p>
            ) : (
              // Focusable, so that the keyboard can scroll it.
              <pre role="region" aria-label={file.path} tabIndex={0} className="mono" style={s.code}>
                {file.contents}
              </pre>
            )}
          </div>
        )}
      </div>
      {isWorkflowTooLarge(workflow) && (
        <div role="alert" style={s.error}>
          {t("tooLarge")}
        </div>
      )}
      <p style={s.hint}>
        {t(runner ? "runner" : "runnerMissing")} {t("notExported")}
      </p>
      <p style={s.hint}>{tWizard("alwaysOnEdit")}</p>
    </div>
  );
}
