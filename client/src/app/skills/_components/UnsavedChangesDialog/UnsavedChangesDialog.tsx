/* UnsavedChangesDialog — asked before leaving a skill with unsaved edits
   (another skill, Create / Import, sidebar, breadcrumbs, shortcuts).
   Save & leave · Discard & leave · Keep editing. Esc = keep editing. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Modal } from "@devdigest/ui";
import { s } from "./styles";

export function UnsavedChangesDialog({
  name,
  canSave,
  saving,
  onSave,
  onDiscard,
  onStay,
}: {
  /** Skill name, or null for a new (not yet created) skill. */
  name: string | null;
  canSave: boolean;
  saving: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onStay: () => void;
}) {
  const t = useTranslations("skills.unsaved");
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onStay();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onStay]);

  return (
    <Modal
      width={460}
      title={t("title")}
      onClose={onStay}
      footer={
        <div style={s.footer}>
          <Button kind="ghost" onClick={onStay} autoFocus>
            {t("stay")}
          </Button>
          <span style={s.spacer} />
          <Button kind="danger" onClick={onDiscard} disabled={saving}>
            {t("discard")}
          </Button>
          <Button kind="primary" icon="Check" onClick={onSave} disabled={!canSave || saving}>
            {saving ? t("saving") : t("save")}
          </Button>
        </div>
      }
    >
      <div style={s.body}>
        {name ? t.rich("body", { name, b: (c) => <b className="mono">{c}</b> }) : t("bodyNew")}
        {!canSave && <div style={s.hint}>{t("invalid")}</div>}
      </div>
    </Modal>
  );
}
