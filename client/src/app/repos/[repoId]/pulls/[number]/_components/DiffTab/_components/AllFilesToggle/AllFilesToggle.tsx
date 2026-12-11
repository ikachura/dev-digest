/* AllFilesToggle — the ⇕ icon button that expands or collapses every file card of
   a list at once (a Smart order group header, or the Original order list). The
   caller owns the OpenAllSignal; this only renders the button for the next action. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import { s } from "./styles";

export function AllFilesToggle({
  nextOpen,
  onToggle,
}: {
  /** What a click does: true = expand all, false = collapse all. */
  nextOpen: boolean;
  onToggle: () => void;
}) {
  const t = useTranslations("prReview");
  const label = t(nextOpen ? "smartDiff.expandAllFiles" : "smartDiff.collapseAllFiles");
  return (
    <button type="button" aria-label={label} title={label} onClick={onToggle} style={s.button}>
      <Icon.ChevronsUpDown size={13} aria-hidden />
    </button>
  );
}
