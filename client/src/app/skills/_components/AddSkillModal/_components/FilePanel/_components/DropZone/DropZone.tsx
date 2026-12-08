/* DropZone — the file picker of the "From file" tab: a large dashed area that opens
   the file dialog on click (or Enter / Space, it is a real file input inside a
   label) and accepts a file dropped onto it. Shows the picked file's name. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, type IconName } from "@devdigest/ui";
import { s } from "./styles";

export function DropZone({
  label,
  accept,
  fileIcon,
  fileName,
  invalid,
  onPick,
}: {
  /** Accessible name of the file input, e.g. "Skill file (.md)". */
  label: string;
  /** `accept` of the file input, e.g. ".md,.zip". */
  accept: string;
  /** Icon shown next to the picked file's name. */
  fileIcon: IconName;
  fileName: string | null;
  invalid: boolean;
  onPick: (file: File | undefined) => void;
}) {
  const t = useTranslations("skills.add.drop");
  const [over, setOver] = React.useState(false);
  const [focused, setFocused] = React.useState(false);
  const FileIcon = Icon[fileIcon];

  return (
    <label
      style={s.zone({ over, focused, invalid, picked: !!fileName })}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onPick(e.dataTransfer.files[0]);
      }}
    >
      <input
        type="file"
        accept={accept}
        aria-label={label}
        onChange={(e) => {
          onPick(e.target.files?.[0]);
          // Picking the same file again must fire onChange again.
          e.target.value = "";
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={s.input}
      />
      {fileName ? (
        <>
          <FileIcon size={18} style={s.icon(true)} aria-hidden />
          <span style={s.picked}>
            <span className="mono" style={s.fileName}>
              {fileName}
            </span>
            <span style={s.hint}>{t("replace")}</span>
          </span>
        </>
      ) : (
        <>
          <Icon.Upload size={22} style={s.icon(false)} aria-hidden />
          <span style={s.title}>
            <span style={s.link}>{t("choose")}</span> {t("orDrop")}
          </span>
          <span style={s.hint}>{t("limit")}</span>
        </>
      )}
    </label>
  );
}
