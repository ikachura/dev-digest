/* OutputGuardNote — in the run trace's stats: what the output guard removed from
   this review's text (data-leaking images, a dump of the reviewer's
   instructions, pipe-to-shell advice, credentials). Nothing removed → nothing shown. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { RunStats } from "@devdigest/shared";
import { s } from "./styles";

export function OutputGuardNote({ hits }: { hits: RunStats["output_guard"] }) {
  const t = useTranslations("runs.trace.guard");
  if (!hits || hits.length === 0) return null;
  return (
    <div role="note" style={s.box} data-testid="output-guard-note">
      <div style={s.head}>
        <Icon.Shield size={14} style={s.icon} aria-hidden />
        <span>{t("title", { count: hits.length })}</span>
      </div>
      <ul style={s.list}>
        {hits.map((h, i) => (
          <li key={i}>
            <span style={s.kind}>{t(`kinds.${h.kind}`)}</span> · <span style={s.where}>{h.where}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
