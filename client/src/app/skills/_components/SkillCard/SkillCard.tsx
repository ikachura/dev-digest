/* SkillCard — one skill in the library list: type-coloured icon, mono name,
   enabled toggle, one-line description, type badge, source label + version, "N agents". */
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
    <div
      data-testid={`skill-card-${skill.id}`}
      data-reveal-id={skill.id}
      onClick={onSelect}
      style={s.card(active, skill.enabled)}
    >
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
        {(skill.injection_flags?.length ?? 0) > 0 && (
          <span
            role="img"
            aria-label={t("injection.cardMark")}
            title={t("injection.cardMark")}
            style={s.unsafe}
            data-testid="skill-unsafe-mark"
          >
            <Icon.AlertOctagon size={14} aria-hidden />
          </span>
        )}
        <span onClick={(e) => e.stopPropagation()}>
          <Toggle on={skill.enabled} onChange={onToggle} size={13} label={t("card.toggleLabel", { name: skill.name })} />
        </span>
      </div>
      {skill.description && (
        <div style={s.description} title={skill.description}>
          {skill.description}
        </div>
      )}
      {/* Source on the left; version, then the type badge, pushed to the right. */}
      <div style={s.metaRow}>
        <span style={s.source}>
          <SourceIcon size={12} aria-hidden />
          {t(`sources.${skill.source}`)}
        </span>
        <span className="mono" style={s.version} title={t("card.versionTitle", { version: skill.version })}>
          {t("editor.version", { version: skill.version })}
        </span>
        <SkillTypeBadge type={skill.type}>{t(`types.${skill.type}`)}</SkillTypeBadge>
      </div>
      <div style={s.footer}>
        <Icon.Cpu size={12} aria-hidden />
        {t("card.agentCount", { count: skill.agent_count ?? 0 })}
      </div>
    </div>
  );
}
