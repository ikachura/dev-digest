/* SkillRow — one skill in the Skills tab: drag handle · checkbox · mono name ·
   type badge. Description shows as a tooltip on hover. Only enabled (linked)
   rows get `reorder`; unlinked rows render a spacer instead of the handle. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Checkbox, Icon } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { SkillTypeBadge } from "../../../../../../../../../components/skills/SkillTypeBadge";
import { s } from "./styles";

export interface SkillRowReorder {
  /** True while a filter is active — reordering a filtered subset is ambiguous. */
  disabled: boolean;
  dragging: boolean;
  handleRef: (el: HTMLElement | null) => void;
  onMove: (delta: number) => void;
  onDragStart: () => void;
  onDragOver: () => void;
  onDragEnd: (cancelled: boolean) => void;
}

export function SkillRow({
  skill,
  checked,
  onToggle,
  reorder,
}: {
  skill: Skill;
  checked: boolean;
  onToggle: (checked: boolean) => void;
  reorder?: SkillRowReorder;
}) {
  const t = useTranslations("agents");
  const canDrag = !!reorder && !reorder.disabled;

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!canDrag) return;
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      reorder.onMove(e.key === "ArrowUp" ? -1 : 1);
    }
  };

  const onDragStart = (e: React.DragEvent<HTMLElement>) => {
    if (!canDrag) return;
    e.dataTransfer?.setData("text/plain", skill.id); // Firefox needs data to start a drag
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
    const row = e.currentTarget.closest("[data-skill-row]");
    if (row && e.dataTransfer?.setDragImage) e.dataTransfer.setDragImage(row, 16, 16);
    reorder.onDragStart();
  };

  // Only enabled rows are drop targets (drag stays inside the enabled group).
  const dropProps = canDrag
    ? {
        onDragOver: (e: React.DragEvent) => {
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
          reorder.onDragOver();
        },
        onDrop: (e: React.DragEvent) => e.preventDefault(),
      }
    : {};

  return (
    <div
      data-skill-row
      data-testid={`skill-row-${skill.id}`}
      title={skill.description || undefined}
      style={s.row({ dragging: !!reorder?.dragging, disabled: !skill.enabled })}
      {...dropProps}
    >
      {reorder ? (
        <button
          type="button"
          ref={reorder.handleRef}
          draggable={canDrag}
          aria-disabled={!canDrag}
          aria-label={t("skills.reorderLabel", { name: skill.name })}
          aria-keyshortcuts="ArrowUp ArrowDown"
          title={canDrag ? t("skills.reorderHint") : t("skills.reorderDisabledHint")}
          onKeyDown={onKeyDown}
          onDragStart={onDragStart}
          onDragEnd={(e) => reorder.onDragEnd(e.dataTransfer?.dropEffect === "none")}
          style={s.handle(canDrag)}
        >
          <Icon.Menu size={14} />
        </button>
      ) : (
        <span style={s.handleSpacer} aria-hidden />
      )}
      <Checkbox
        checked={checked}
        onChange={onToggle}
        label={
          <span className="mono" style={s.name}>
            {skill.name}
          </span>
        }
      />
      {!skill.enabled && <span style={s.disabledHint}>{t("skills.globallyDisabled")}</span>}
      <SkillTypeBadge type={skill.type} style={s.badge}>
        {t(`skills.types.${skill.type}`)}
      </SkillTypeBadge>
    </div>
  );
}
