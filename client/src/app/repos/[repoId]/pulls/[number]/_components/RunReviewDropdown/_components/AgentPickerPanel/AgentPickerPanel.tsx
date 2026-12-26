/* AgentPickerPanel — the open list: agents with a checkbox and the expected time,
   Clear, the run button and the way to the agent settings. */
"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, Checkbox, Icon, Skeleton } from "@devdigest/ui";
import { RunAgentsButton, type AgentLaunch, type useAgentChoice } from "@/components/agent-picker";
import { formatDuration } from "@/lib/format";
import type { useAgents } from "@/lib/hooks/agents";
import { useRunEstimates } from "@/lib/hooks/multi-agent";
import { s } from "./styles";

interface AgentPickerPanelProps {
  id: string;
  prId: string;
  agents: ReturnType<typeof useAgents>;
  choice: ReturnType<typeof useAgentChoice>;
  launch: AgentLaunch;
  warnMerged: boolean;
}

export function AgentPickerPanel({ id, prId, agents, choice, launch, warnMerged }: AgentPickerPanelProps) {
  const t = useTranslations("prReview.runReview");
  const { data: estimates } = useRunEstimates();
  const titleId = `${id}-title`;
  const list = agents.data;

  return (
    <div id={id} role="group" aria-labelledby={titleId} style={s.panel}>
      {warnMerged && (
        <div style={s.warning}>
          <Icon.AlertTriangle size={13} style={{ color: "var(--warn)", flexShrink: 0 }} />
          {t("mergedWarning")}
        </div>
      )}
      <div style={s.head}>
        <span id={titleId} style={s.title}>
          {t("pickAgents")}
        </span>
        <button type="button" style={s.clear} onClick={choice.clear}>
          {t("clear")}
        </button>
      </div>

      {list ? (
        <div style={s.list}>
          {list.map((agent) => (
            <Checkbox
              key={agent.id}
              checked={choice.isChosen(agent.id)}
              onChange={() => choice.toggle(agent.id)}
              label={
                <span style={s.agent}>
                  <Icon.Cpu size={14} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
                  <span style={s.name}>{agent.name}</span>
                  {!agent.enabled && <span style={s.disabled}>{t("disabled")}</span>}
                  <span className="mono" style={s.time}>
                    {formatDuration(estimates?.find((e) => e.agent_id === agent.id)?.avg_duration_ms ?? null)}
                  </span>
                </span>
              }
            />
          ))}
          {list.length === 0 && (
            <Link href="/agents" style={s.link}>
              <Icon.Plus size={14} />
              {t("noAgents")}
            </Link>
          )}
        </div>
      ) : agents.isError ? (
        <div role="alert" style={s.loadError}>
          {t("agentsError")}
          <Button size="sm" onClick={() => void agents.refetch()}>
            {t("retry")}
          </Button>
        </div>
      ) : (
        <Skeleton height={48} />
      )}

      <div style={s.section}>
        <RunAgentsButton prId={prId} agentIds={choice.chosen} launch={launch} full />
      </div>
      <div style={s.section}>
        <Link href="/agents" style={s.link}>
          <Icon.Settings size={14} />
          {t("configureAgents")}
        </Link>
      </div>
    </div>
  );
}
