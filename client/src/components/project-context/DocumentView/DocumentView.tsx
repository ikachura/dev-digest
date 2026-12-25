/* DocumentView — a project document rendered as read-only markdown (images are
   never loaded, and links into the repository are plain text, see Markdown). Warns about suspicious instructions above the
   text; a too large file shows a message instead of its text. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, Markdown } from "@devdigest/ui";
import type { ContextDocumentContent } from "@devdigest/shared";
import { s } from "./styles";

export function DocumentView({ document: doc }: { document: ContextDocumentContent }) {
  const t = useTranslations("context.document");
  if (doc.status === "too_large" || doc.content === null) return <p style={s.message}>{t("tooLarge")}</p>;
  const flags = doc.injection_flags;
  return (
    <div>
      {flags.length > 0 && (
        <div role="note" style={s.warning}>
          <div style={s.warningTitle}>
            <Icon.AlertTriangle size={15} aria-hidden />
            {t("injectionTitle", { count: flags.length })}
          </div>
          <p style={s.warningBody}>{t("injectionBody")}</p>
          <ul style={s.flags}>
            {flags.map((f) => (
              <li key={`${f.line}:${f.rule}`}>
                {t(`injectionRules.${f.rule}`)} · {t("injectionLine", { line: f.line })}
                {f.excerpt && (
                  <code className="mono" style={s.excerpt}>
                    {f.excerpt}
                  </code>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {doc.content.trim() === "" ? (
        <p style={s.message}>{t("empty")}</p>
      ) : (
        <div className="dd-doc-md" style={s.content}>
          <Markdown relativeLinks="text">{doc.content}</Markdown>
        </div>
      )}
    </div>
  );
}
