/* AgentEditor — agent editor shell: Config (model + system prompt), Skills
   (linked skills + order, M2), Context (attached documents, SPEC-01), Evals
   (cases and eval runs, SPEC-11), Stats (finished runs of a period, SPEC-06) and CI (installations and CI runs,
   SPEC-09).
   Tab state lives in ?tab=. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Tabs } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { CiTab } from "./_components/CiTab";
import { ConfigTab } from "./_components/ConfigTab";
import { ContextTab } from "./_components/ContextTab";
import { EvalsTab } from "./_components/EvalsTab";
import { SkillsTab } from "./_components/SkillsTab";
import { StatsTab } from "./_components/StatsTab";
import { TABS } from "./constants";
import { s } from "./styles";

export function AgentEditor({
  agent,
  tab,
  onTab,
  onDeleted,
}: {
  agent: Agent;
  tab: string;
  onTab: (t: string) => void;
  /** Called after the agent was deleted from its Config tab. */
  onDeleted?: () => void;
}) {
  const t = useTranslations("agents");
  const tabs = TABS.map((tb) => ({ key: tb.key, label: t(tb.labelKey), icon: tb.icon }));
  return (
    <div style={s.wrap}>
      <div style={s.tabsBar}>
        <Tabs tabs={tabs} value={tab} onChange={onTab} pad="0 24px" />
      </div>
      <div style={s.body}>
        {tab === "skills" && <SkillsTab key={agent.id} agentId={agent.id} />}
        {tab === "context" && <ContextTab key={agent.id} agentId={agent.id} />}
        {tab === "evals" && <EvalsTab key={agent.id} agentId={agent.id} />}
        {tab === "stats" && <StatsTab key={agent.id} agentId={agent.id} />}
        {tab === "ci" && <CiTab key={agent.id} agent={agent} />}
        {tab === "config" && <ConfigTab agent={agent} onDeleted={onDeleted} />}
      </div>
    </div>
  );
}
