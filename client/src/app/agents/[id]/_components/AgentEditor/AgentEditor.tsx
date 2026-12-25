/* AgentEditor — agent editor shell: Config (model + system prompt), Skills
   (linked skills + order, M2) and Context (attached documents, SPEC-01). Later milestones add Evals/Stats/CI tabs.
   Tab state lives in ?tab=. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Tabs } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { ConfigTab } from "./_components/ConfigTab";
import { ContextTab } from "./_components/ContextTab";
import { SkillsTab } from "./_components/SkillsTab";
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
        {tab !== "skills" && tab !== "context" && <ConfigTab agent={agent} onDeleted={onDeleted} />}
      </div>
    </div>
  );
}
