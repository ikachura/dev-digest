/* ContextTab — project documents every agent using this skill inherits
   (SPEC-01): the shared documents panel plus how they reach the prompt. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ContextDocumentsPanel } from "../../../../../../components/project-context/ContextDocumentsPanel";
import { SerializesAs } from "./_components/SerializesAs";

export function ContextTab({ skillId }: { skillId: string }) {
  const t = useTranslations("skills.context");
  return (
    <ContextDocumentsPanel
      owner={{ kind: "skill", id: skillId }}
      title={t("title")}
      hint={t("hint")}
      counter={(counts) => t("counter", counts)}
      renderFooter={(paths) => <SerializesAs paths={paths} />}
    />
  );
}
