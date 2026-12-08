/* ConfigTab — the skill form: enabled toggle, name / description / type,
   the body editor, Save · Discard · Delete. Draft state and the save/delete
   logic live in SkillEditor (the Preview tab renders the same draft). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, FormField, Toggle } from "@devdigest/ui";
import { SkillFields } from "../../../SkillFields";
import type { RequiredSkillField } from "../../../../helpers";
import type { SkillDraft } from "../../helpers";
import { BodyEditor } from "./_components/BodyEditor";
import { s } from "./styles";

export interface ConfigTabProps {
  version: number;
  draft: SkillDraft;
  onDraft: (patch: Partial<SkillDraft>) => void;
  dirty: boolean;
  canSave: boolean;
  /** Required fields still empty (explains a disabled Save / Create). */
  missing: RequiredSkillField[];
  saving: boolean;
  nameError: string | null;
  /** Save/delete failure other than a name problem. */
  error: string | null;
  enabled: boolean;
  onEnabled: (enabled: boolean) => void;
  onSave: () => void;
  onDiscard: () => void;
  onDelete?: () => void;
  deleting?: boolean;
}

export function ConfigTab(p: ConfigTabProps) {
  const t = useTranslations("skills");
  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("config.title")}</h2>
        <Badge mono color="var(--text-secondary)">
          {t("editor.version", { version: p.version })}
        </Badge>
        <div style={s.headerRight}>
          {p.dirty && (
            <span role="status" style={s.unsaved}>
              <span style={s.unsavedDot} aria-hidden />
              {t("config.unsaved")}
            </span>
          )}
          <label style={s.enabledLabel}>
            {t("config.enabled")}
            <Toggle on={p.enabled} onChange={p.onEnabled} size={16} label={t("config.enabled")} />
          </label>
        </div>
      </div>

      <SkillFields value={p.draft} onChange={p.onDraft} nameError={p.nameError} />

      <FormField label={t("config.body")} required hint={t("config.bodyHint")}>
        <BodyEditor
          fileName={`${p.draft.name || "skill"}.md`}
          value={p.draft.body}
          onChange={(body) => p.onDraft({ body })}
        />
      </FormField>

      <div style={s.actions}>
        <Button kind="primary" icon="Check" onClick={p.onSave} disabled={!p.canSave || p.saving}>
          {p.saving ? t("config.saving") : t("config.save")}
        </Button>
        <Button kind="secondary" onClick={p.onDiscard} disabled={!p.dirty || p.saving}>
          {t("config.discard")}
        </Button>
        {p.missing.length > 0 && p.dirty && (
          <span role="status" style={s.missing}>
            {t("config.missing", { fields: p.missing.map((f) => t(`config.${f}`)).join(", ") })}
          </span>
        )}
        <span style={s.spacer} />
        {p.onDelete && (
          <Button kind="danger" icon="Trash" onClick={p.onDelete} disabled={p.deleting}>
            {t("config.delete")}
          </Button>
        )}
      </div>
      {p.error && (
        <div role="alert" style={s.error}>
          {p.error}
        </div>
      )}
    </div>
  );
}
