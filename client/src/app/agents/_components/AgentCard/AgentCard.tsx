/* AgentCard — model chip, skills count, enabled toggle. Deleting lives in the
   agent editor (Config tab), not on the card. Stats are an A5 mount; we render
   the provider/model + skill count here. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, Badge, Toggle } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { MODEL_CHIP_COLOR } from "./constants";
import { modelLabel } from "./helpers";
import { SKILLS_BADGE_BG, s } from "./styles";

export function AgentCard({
  ag,
  active,
  skillCount,
  onClick,
  onToggle,
}: {
  ag: Agent;
  active?: boolean;
  skillCount?: number;
  onClick?: () => void;
  onToggle?: (enabled: boolean) => void;
}) {
  const t = useTranslations("agents");
  return (
    <div data-reveal-id={ag.id} onClick={onClick} style={s.card(!!active, ag.enabled)}>
      <div style={s.headerRow}>
        <div style={s.iconBox}>
          <Icon.Cpu size={15} />
        </div>
        <span style={s.name} title={ag.name}>
          {ag.name}
        </span>
        {onToggle && (
          <div onClick={(e) => e.stopPropagation()}>
            <Toggle on={ag.enabled} onChange={onToggle} size={14} />
          </div>
        )}
      </div>
      <div style={s.description}>{ag.description || t("card.noDescription")}</div>
      <div style={s.metaRow}>
        <span className="mono" style={s.modelChip(MODEL_CHIP_COLOR)} title={ag.model}>
          {modelLabel(ag.model)}
        </span>
        {skillCount != null && (
          <span style={s.skills}>
            <Badge color="var(--text-secondary)" bg={SKILLS_BADGE_BG} icon="Sparkles">
              {t("card.skillCount", { count: skillCount })}
            </Badge>
          </span>
        )}
      </div>
    </div>
  );
}
