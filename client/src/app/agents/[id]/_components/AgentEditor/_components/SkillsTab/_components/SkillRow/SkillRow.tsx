/* SkillRow — one skill in the Skills tab: drag handle · checkbox · mono name ·
   type badge · "#N" prompt position (linked rows only). Description shows as a tooltip on hover. Only enabled (linked)
   rows get `reorder`; unlinked rows render a spacer instead of the handle. */
"use client";

import React from "react";
import Link from "next/link";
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
  position,
}: {
  skill: Skill;
  checked: boolean;
  onToggle: (checked: boolean) => void;
  reorder?: SkillRowReorder;
  /** 1-based place in the assembled prompt; linked rows only. */
  position?: number;
}) {
  const t = useTranslations("agents");
  const canDrag = !!reorder && !reorder.disabled;
  // Suspicious instructions in the body: the toggle is frozen as it is. Unlinked →
  // cannot be switched on. Linked before it was flagged → stays on but paused: the
  // run guard skips it, and once the skill is fixed it is back in this agent's
  // reviews with no change here.
  const unsafe = (skill.injection_flags?.length ?? 0) > 0;
  const locked = unsafe;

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
        disabled={locked}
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
      {position != null && (
        <span className="mono tnum" style={s.position} title={t("skills.positionTitle", { position })}>
          #{position}
        </span>
      )}
      {unsafe && (
        <span style={s.unsafe} role="note">
          <Icon.AlertOctagon size={13} aria-hidden />
          {checked ? t("skills.unsafeLinked") : t("skills.unsafeBlocked")}
          <Link href={`/skills?skill=${skill.id}`} style={s.unsafeLink} onClick={(e) => e.stopPropagation()}>
            {t("skills.unsafeFix")}
          </Link>
        </span>
      )}
    </div>
  );
}
