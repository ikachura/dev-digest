/* ContextTab — project documents the agent brings to its reviews (SPEC-01):
   the shared documents panel with the agent's own texts. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ContextDocumentsPanel } from "../../../../../../../components/project-context/ContextDocumentsPanel";

export function ContextTab({ agentId }: { agentId: string }) {
  const t = useTranslations("agents.context");
  return (
    <ContextDocumentsPanel
      owner={{ kind: "agent", id: agentId }}
      title={t("title")}
      hint={t.rich("hint", { code: (chunks) => <code className="mono">{chunks}</code> })}
      counter={(counts) => t("counter", counts)}
    />
  );
}
