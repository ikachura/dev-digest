/* AgentField — the agent of the case: a choice for a new case, text for a saved one (AC-10). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SelectInput } from "@devdigest/ui";
import { useAgents } from "@/lib/hooks/agents";
import { s } from "../../styles";
import { Field } from "../Field";

interface AgentFieldProps {
  agentId: string | null;
  saved: boolean;
  onChange: (agentId: string | null) => void;
}

export function AgentField({ agentId, saved, onChange }: AgentFieldProps) {
  const t = useTranslations("evalCase.agent");
  const agents = useAgents();
  const list = agents.data ?? [];
  const known = list.find((a) => a.id === agentId);

  if (saved) {
    return (
      <div>
        <div style={s.fieldLabel}>{t("label")}</div>
        <div style={s.staticValue}>{known?.name ?? (agents.isPending ? t("loading") : agentId)}</div>
      </div>
    );
  }

  const options = list.map((a) => ({ value: a.id, label: a.name }));
  // Until the names are there the chosen agent must not look like another one.
  if (agentId && !known) options.unshift({ value: agentId, label: agents.isPending ? t("loading") : agentId });
  if (!agentId) options.unshift({ value: "", label: t("choose") });

  return (
    <div>
      <Field label={t("label")}>
        <SelectInput mono={false} value={agentId ?? ""} options={options} onChange={(id) => onChange(id || null)} />
      </Field>
      {agents.isError && !agents.data && <p style={s.problem}>{t("loadError")}</p>}
      {!agentId && <p style={s.hint}>{t("required")}</p>}
    </div>
  );
}
