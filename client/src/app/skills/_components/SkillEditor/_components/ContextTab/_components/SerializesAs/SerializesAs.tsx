/* SerializesAs — the prompt section the attached documents go into, as a list
   of paths in order; the file texts are only added at run time. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { s } from "./styles";

/** Heading of the section in the review prompt (reviewer-core), not UI copy. */
const PROMPT_HEADING = "## Project context";

export function SerializesAs({ paths }: { paths: readonly string[] }) {
  const t = useTranslations("skills.context");
  return (
    <section style={s.wrap} aria-label={t("serializesAs")}>
      <h3 style={s.title}>{t("serializesAs")}</h3>
      <pre className="mono" style={s.pre}>
        {[PROMPT_HEADING, ...paths.map((p) => `- ${p}`)].join("\n")}
      </pre>
      <p style={s.note}>{t("serializesNote")}</p>
    </section>
  );
}
