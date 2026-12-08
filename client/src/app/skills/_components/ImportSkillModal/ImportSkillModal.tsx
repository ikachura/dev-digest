/* ImportSkillModal — import a skill from a .md or .zip: the server parses it
   into a preview (never writes); the user reviews / edits name, description and
   type, reads the body and the ignored files, then "Save skill" creates it with
   source "imported_url". Cancel saves nothing. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon, Markdown, Modal } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { useCreateSkill, useImportSkillPreview } from "../../../../lib/hooks/skills";
import { useToast } from "../../../../lib/toast";
import { MAX_IMPORT_BYTES } from "../../constants";
import { errorCode, validateSkillInput } from "../../helpers";
import { useSkillErrorMessage } from "../../useSkillErrorMessage";
import { SkillFields, type SkillMeta } from "../SkillFields";
import { readFileAsBase64 } from "./helpers";
import { s } from "./styles";

export function ImportSkillModal({ onClose, onSaved }: { onClose: () => void; onSaved: (skill: Skill) => void }) {
  const t = useTranslations("skills");
  const toast = useToast();
  const errorMessage = useSkillErrorMessage();
  const preview = useImportSkillPreview();
  const create = useCreateSkill();
  const [fileName, setFileName] = React.useState<string | null>(null);
  const [localError, setLocalError] = React.useState<string | null>(null);
  const [meta, setMeta] = React.useState<SkillMeta | null>(null);

  const onFile = async (file: File | undefined) => {
    preview.reset();
    create.reset();
    setMeta(null);
    setLocalError(null);
    if (!file) return;
    setFileName(file.name);
    // The import route caps the body; reject big files before encoding them.
    if (file.size > MAX_IMPORT_BYTES) return setLocalError("file_too_large");
    let content_base64: string;
    try {
      content_base64 = await readFileAsBase64(file);
    } catch {
      return setLocalError("read_failed");
    }
    preview.mutate(
      { filename: file.name, content_base64 },
      { onSuccess: (p) => setMeta({ name: p.name, description: p.description, type: p.type }) },
    );
  };

  const data = preview.data;
  const input = meta && data ? { ...meta, body: data.body } : null;
  const { valid, nameInvalid } = input ? validateSkillInput(input) : { valid: false, nameInvalid: false };
  const nameTaken = errorCode(create.error) === "skill_name_taken";
  const nameError = nameInvalid ? t("config.nameInvalid") : nameTaken ? errorMessage(create.error) : null;
  const fileError = localError ? errorMessage(localError) : preview.error ? errorMessage(preview.error) : null;
  const saveError = create.error && !nameTaken ? errorMessage(create.error) : null;

  const save = () => {
    if (!input || !valid) return;
    create.mutate(
      { ...input, source: "imported_url" },
      {
        onSuccess: (skill) => {
          toast.success(t("import.savedToast", { name: skill.name }));
          onSaved(skill);
        },
      },
    );
  };

  return (
    <Modal
      width={760}
      title={t("import.title")}
      subtitle={t("import.subtitle")}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          <Button kind="secondary" onClick={onClose}>
            {t("import.cancel")}
          </Button>
          <Button kind="primary" icon="Check" onClick={save} disabled={!valid || create.isPending}>
            {create.isPending ? t("import.saving") : t("import.save")}
          </Button>
        </div>
      }
    >
      <div style={s.body}>
        <label style={s.fileRow}>
          <span style={s.sectionTitle}>{t("import.fileLabel")}</span>
          <input
            type="file"
            accept=".md,.zip"
            aria-label={t("import.fileLabel")}
            onChange={(e) => onFile(e.target.files?.[0])}
            style={s.fileInput}
          />
        </label>
        {preview.isPending && fileName && <div style={s.muted}>{t("import.parsing", { file: fileName })}</div>}
        {fileError && (
          <div role="alert" style={s.error}>
            {fileError}
          </div>
        )}

        {data && meta && (
          <>
            <div style={s.trust} role="note">
              <Icon.AlertTriangle size={15} style={s.trustIcon} aria-hidden />
              <span>{t("import.trustNote")}</span>
            </div>
            <div style={s.muted} className="mono">
              {t("import.sourceFile", { file: data.source_file })}
            </div>
            <div>
              <SkillFields value={meta} onChange={(p) => { create.reset(); setMeta({ ...meta, ...p }); }} nameError={nameError} />
            </div>
            {data.warnings.length > 0 && (
              <div>
                <div style={s.sectionTitle}>{t("import.warnings")}</div>
                <ul style={s.list}>
                  {data.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
            {data.ignored_files.length > 0 && (
              <div>
                <div style={s.sectionTitle}>{t("import.ignoredTitle", { count: data.ignored_files.length })}</div>
                <ul style={s.list} aria-label={t("import.ignoredTitle", { count: data.ignored_files.length })}>
                  {data.ignored_files.map((f) => (
                    <li key={f} className="mono">
                      {f}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div>
              <div style={s.sectionTitle}>{t("import.bodyTitle")}</div>
              <div className="dd-skill-md" style={s.bodyBox} data-testid="import-body">
                <Markdown>{data.body}</Markdown>
              </div>
            </div>
            {saveError && (
              <div role="alert" style={s.error}>
                {saveError}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
