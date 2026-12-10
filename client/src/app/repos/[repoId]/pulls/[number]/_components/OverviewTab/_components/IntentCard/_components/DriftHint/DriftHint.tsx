/* DriftHint — "N changed files look outside the stated intent" disclosure of
   IntentCard, with the file list on demand. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import { driftCount } from "../../helpers";
import { s } from "../../styles";

interface DriftHintProps {
  files: readonly string[];
}

export function DriftHint({ files }: DriftHintProps) {
  const t = useTranslations("brief.intent");
  const [open, setOpen] = React.useState(false);
  const listId = React.useId();
  const count = driftCount(files);
  if (count === 0) return null;
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((v) => !v)}
        style={s.disclosure("var(--warn)")}
      >
        <Icon.AlertTriangle size={14} aria-hidden />
        {t("drift", { count })}
        <span style={s.disclosureHint}>{open ? t("driftHide") : t("driftShow")}</span>
      </button>
      {open && (
        <ul id={listId} className="mono" style={s.fileList}>
          {files.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
