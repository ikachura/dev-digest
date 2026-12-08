/* SkillCard — one skill in the library list: type-coloured icon, mono name,
   enabled toggle, one-line description, type badge, source label, "N agents". */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, Toggle } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { SkillTypeBadge, TYPE_COLORS } from "../../../../components/skills/SkillTypeBadge";
import { SOURCE_ICONS } from "./constants";
import { s } from "./styles";

export function SkillCard({
  skill,
  active = false,
  onSelect,
  onToggle,
}: {
  skill: Skill;
  active?: boolean;
  onSelect: () => void;
  onToggle: (enabled: boolean) => void;
}) {
  const t = useTranslations("skills");
  const SourceIcon = Icon[SOURCE_ICONS[skill.source]];
  return (
    <div data-testid={`skill-card-${skill.id}`} onClick={onSelect} style={s.card(active, skill.enabled)}>
      <div style={s.headerRow}>
        <Icon.Sparkles size={14} style={s.icon(TYPE_COLORS[skill.type].color)} aria-hidden />
        {/* The name is the keyboard / screen-reader target; the whole card is clickable by mouse. */}
        <button
          type="button"
          className="mono"
          aria-current={active ? "true" : undefined}
          onClick={(e) => {
            e.stopPropagation();
            onSelect();
          }}
          style={s.name}
        >
          {skill.name}
        </button>
        <span onClick={(e) => e.stopPropagation()}>
          <Toggle on={skill.enabled} onChange={onToggle} size={13} label={t("card.toggleLabel", { name: skill.name })} />
        </span>
      </div>
      {skill.description && (
        <div style={s.description} title={skill.description}>
          {skill.description}
        </div>
      )}
      <div style={s.metaRow}>
        <SkillTypeBadge type={skill.type}>{t(`types.${skill.type}`)}</SkillTypeBadge>
        <span style={s.source}>
          <SourceIcon size={12} aria-hidden />
          {t(`sources.${skill.source}`)}
        </span>
      </div>
      <div style={s.footer}>
        <Icon.Cpu size={12} aria-hidden />
        {t("card.agentCount", { count: skill.agent_count ?? 0 })}
      </div>
    </div>
  );
}
