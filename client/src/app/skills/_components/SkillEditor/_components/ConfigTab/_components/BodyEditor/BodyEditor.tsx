/* BodyEditor — the skill body as a code-editor-like monospace textarea:
   file header `<name>.md`, "unsaved" badge, ≈ token estimate, line numbers.
   No wrapping, so each gutter number lines up with one textarea line. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Icon } from "@devdigest/ui";
import { estimateTokens } from "../../../../helpers";
import { s } from "./styles";

export function BodyEditor({
  fileName,
  value,
  onChange,
  dirty,
}: {
  fileName: string;
  value: string;
  onChange: (v: string) => void;
  dirty: boolean;
}) {
  const t = useTranslations("skills");
  const lines = value.split("\n").length;
  const gutter = Array.from({ length: lines }, (_, i) => i + 1).join("\n");
  return (
    <div style={s.frame}>
      <div style={s.header}>
        <Icon.FileText size={13} aria-hidden />
        <span className="mono">{fileName}</span>
        {dirty && (
          <Badge color="var(--warn)" bg="var(--warn-bg)">
            {t("config.unsaved")}
          </Badge>
        )}
        <span className="tnum" style={s.tokens}>
          {t("config.tokens", { count: estimateTokens(value) })}
        </span>
      </div>
      <div style={s.scroller}>
        <div className="mono tnum" style={s.gutter} aria-hidden>
          {gutter}
        </div>
        <textarea
          className="mono"
          aria-label={t("config.bodyLabel")}
          value={value}
          wrap="off"
          spellCheck={false}
          onChange={(e) => onChange(e.target.value)}
          style={s.textarea(lines)}
        />
      </div>
    </div>
  );
}
