/* AgentCards — one card per agent: checkbox, description, expected time and cost. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Checkbox } from "@devdigest/ui";
import type { Agent, AgentRunEstimate } from "@devdigest/shared";
import type { useAgentChoice } from "@/components/agent-picker";
import { formatDuration, formatUsd } from "@/lib/format";
import { s } from "./styles";

interface AgentCardsProps {
  agents: readonly Agent[];
  estimates: readonly AgentRunEstimate[] | undefined;
  choice: ReturnType<typeof useAgentChoice>;
}

export function AgentCards({ agents, estimates, choice }: AgentCardsProps) {
  const t = useTranslations("prReview");
  return (
    <ul style={s.list}>
      {agents.map((agent) => {
        const estimate = estimates?.find((e) => e.agent_id === agent.id);
        const checked = choice.isChosen(agent.id);
        return (
          <li key={agent.id} style={s.card(checked)}>
            <Checkbox
              checked={checked}
              onChange={() => choice.toggle(agent.id)}
              label={
                <span style={s.body}>
                  <span style={s.text}>
                    <span style={s.name}>{agent.name}</span>
                    {!agent.enabled && <span style={s.disabled}>{t("runReview.disabled")}</span>}
                    <span style={s.description}>{agent.description}</span>
                  </span>
                  <span className="mono" style={s.estimate}>
                    {t("configureRun.estimate", {
                      time: formatDuration(estimate?.avg_duration_ms ?? null),
                      cost: formatUsd(estimate?.avg_cost_usd, { estimated: estimate?.cost_estimated }),
                    })}
                  </span>
                </span>
              }
            />
          </li>
        );
      })}
    </ul>
  );
}
