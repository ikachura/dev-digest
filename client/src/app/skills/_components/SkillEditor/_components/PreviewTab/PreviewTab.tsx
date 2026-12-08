/* PreviewTab — the (draft) skill body rendered as markdown, the way the
   reviewing agent receives it. Uses the safe @devdigest/ui Markdown renderer. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Markdown } from "@devdigest/ui";
import { s } from "./styles";

export function PreviewTab({ body }: { body: string }) {
  const t = useTranslations("skills");
  return (
    <div style={s.wrap}>
      <h2 style={s.h2}>{t("preview.title")}</h2>
      <p style={s.subtitle}>{t("preview.subtitle")}</p>
      <div className="dd-skill-md" style={s.paper} data-testid="skill-preview">
        {body.trim() ? <Markdown>{body}</Markdown> : <span style={s.empty}>{t("preview.empty")}</span>}
      </div>
    </div>
  );
}
