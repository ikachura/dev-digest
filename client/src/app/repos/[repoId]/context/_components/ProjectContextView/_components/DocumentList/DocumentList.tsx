/* DocumentList — the repository's documents by path: name, folder, type and
   the "too large" / suspicious marks. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { ContextDocument } from "@devdigest/shared";
import { DocumentTypeBadge } from "../../../../../../../../components/project-context/DocumentTypeBadge";
import { s } from "./styles";

export function DocumentList({
  documents,
  selected,
  onSelect,
}: {
  documents: ContextDocument[];
  selected: string | undefined;
  onSelect: (path: string) => void;
}) {
  const t = useTranslations("context");
  return (
    <ul style={s.list} aria-label={t("panel.listLabel")}>
      {documents.map((doc) => {
        const cut = doc.path.lastIndexOf("/") + 1;
        const current = doc.path === selected;
        return (
          <li key={doc.path}>
            <button type="button" style={s.item(current)} aria-current={current} onClick={() => onSelect(doc.path)}>
              <span className="mono" style={s.name}>
                {doc.path.slice(cut)}
              </span>
              <span className="mono" style={s.folder}>
                {doc.path.slice(0, cut)}
              </span>
              <span style={s.marks}>
                <DocumentTypeBadge type={doc.type} />
                {doc.status === "too_large" && (
                  <span style={s.mark} title={t("row.tooLargeHint")}>
                    {t("row.tooLarge")}
                  </span>
                )}
                {doc.suspicious && <span style={s.mark}>{t("row.suspicious")}</span>}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
