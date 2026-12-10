/* IntentSources — collapsed "Sources (N)" list: every input the intent was
   derived from, with a status icon + label, the ref and how many chars fed it. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@devdigest/ui";
import type { IntentSource } from "@devdigest/shared";
import { SOURCE_STATUS_ICONS } from "../../constants";
import { sortSources } from "../../helpers";
import { s } from "../../styles";

interface IntentSourcesProps {
  sources: readonly IntentSource[];
}

export function IntentSources({ sources }: IntentSourcesProps) {
  const t = useTranslations("brief.intent");
  const [open, setOpen] = React.useState(false);
  const listId = React.useId();
  const Chevron = open ? Icon.ChevronDown : Icon.ChevronRight;
  if (sources.length === 0) return null;

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((v) => !v)}
        style={s.disclosure("var(--text-secondary)")}
      >
        <Chevron size={14} aria-hidden />
        {t("sources", { count: sources.length })}
      </button>
      {open && (
        <ul id={listId} style={s.sourceList}>
          {sortSources(sources).map((src, i) => {
            const st = SOURCE_STATUS_ICONS[src.status];
            const I = Icon[st.icon];
            return (
              <li key={`${src.kind}:${src.ref}:${i}`} style={s.sourceRow}>
                <span style={s.sourceStatus(st.color)}>
                  <I size={13} aria-hidden />
                  {t(`source.status.${src.status}`)}
                </span>
                <span style={s.sourceKind}>{t(`source.kind.${src.kind}`)}</span>
                <span className="mono" style={s.sourceRef}>
                  {src.ref}
                </span>
                {src.chars > 0 && <span style={s.sourceMeta}>{t("sourceChars", { count: src.chars })}</span>}
                {src.note && <span style={s.sourceMeta}>{src.note}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
