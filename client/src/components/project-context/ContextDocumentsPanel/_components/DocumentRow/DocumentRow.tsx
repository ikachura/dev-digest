/* DocumentRow — one document: drag handle · checkbox · name and folder · marks ·
   type badge · Preview. Only own (attached) rows get `reorder`; an inherited row
   is read-only and names its skill instead of a checkbox. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Checkbox, Icon } from "@devdigest/ui";
import { DocumentTypeBadge } from "../../../DocumentTypeBadge";
import { splitPath, type DocumentRowData } from "../../helpers";
import { s } from "./styles";

export interface DocumentRowReorder {
  /** True while a filter is active — reordering a filtered subset is ambiguous. */
  disabled: boolean;
  dragging: boolean;
  handleRef: (el: HTMLElement | null) => void;
  onMove: (delta: number) => void;
  onDragStart: () => void;
  onDragOver: () => void;
  onDragEnd: (cancelled: boolean) => void;
}

export function DocumentRow({
  row,
  onToggle,
  onPreview,
  reorder,
}: {
  row: DocumentRowData;
  onToggle: (checked: boolean) => void;
  /** Gets the pressed button, so focus can return to it. */
  onPreview: (opener: HTMLElement) => void;
  reorder?: DocumentRowReorder;
}) {
  const t = useTranslations("context.row");
  const { path, type, status, suspicious } = row.doc;
  const { folder, name } = splitPath(path);
  const canDrag = !!reorder && !reorder.disabled;
  const label = (
    <span className="mono" style={s.label}>
      <span style={s.name}>{name}</span> <span style={s.folder}>{folder}</span>
    </span>
  );

  // Only own rows are drop targets (drag stays inside the attached group).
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
    <div role="listitem" data-document-row style={s.row(row.kind === "own", !!reorder?.dragging)} {...dropProps}>
      {reorder ? <DragHandle path={path} reorder={reorder} /> : <span style={s.handleSpacer} aria-hidden />}
      {row.kind === "inherited" ? (
        <span style={s.inherited}>
          <Icon.Sparkles size={14} aria-hidden style={s.inheritedIcon} />
          {label}
          <Badge>{t("viaSkill", { name: row.doc.via_skill.name })}</Badge>
        </span>
      ) : (
        <Checkbox
          checked={row.kind === "own"}
          onChange={onToggle}
          // An attached file that became too large can still be detached.
          disabled={row.kind === "available" && status === "too_large"}
          label={label}
        />
      )}
      {status === "not_found" && (
        <span style={s.mark} title={t("notFoundHint")}>
          <Icon.XCircle size={13} aria-hidden /> {t("notFound")}
        </span>
      )}
      {status === "too_large" && (
        <span style={s.mark} title={t("tooLargeHint")}>
          <Icon.AlertTriangle size={13} aria-hidden /> {t("tooLarge")}
        </span>
      )}
      {suspicious && (
        <span style={s.mark} title={t("suspiciousHint")}>
          <Icon.AlertTriangle size={13} aria-hidden /> {t("suspicious")}
        </span>
      )}
      <span style={s.end}>
        {type && <DocumentTypeBadge type={type} />}
        {status === "ok" && (
          <Button
            kind="ghost"
            size="sm"
            icon="Eye"
            aria-label={t("previewLabel", { path })}
            onClick={(e) => onPreview(e.currentTarget)}
          >
            {t("preview")}
          </Button>
        )}
      </span>
    </div>
  );
}

function DragHandle({ path, reorder }: { path: string; reorder: DocumentRowReorder }) {
  const t = useTranslations("context.row");
  const canDrag = !reorder.disabled;

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!canDrag || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    reorder.onMove(e.key === "ArrowUp" ? -1 : 1);
  };

  const onDragStart = (e: React.DragEvent<HTMLElement>) => {
    if (!canDrag) return;
    e.dataTransfer?.setData("text/plain", path); // Firefox needs data to start a drag
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
    const row = e.currentTarget.closest("[data-document-row]");
    if (row && e.dataTransfer?.setDragImage) e.dataTransfer.setDragImage(row, 16, 16);
    reorder.onDragStart();
  };

  return (
    <button
      type="button"
      ref={reorder.handleRef}
      draggable={canDrag}
      aria-disabled={!canDrag}
      aria-label={t("reorderLabel", { path })}
      aria-keyshortcuts="ArrowUp ArrowDown"
      title={canDrag ? t("reorderHint") : t("reorderDisabledHint")}
      onKeyDown={onKeyDown}
      onDragStart={onDragStart}
      onDragEnd={(e) => reorder.onDragEnd(e.dataTransfer?.dropEffect === "none")}
      style={s.handle(canDrag)}
    >
      <Icon.Menu size={14} />
    </button>
  );
}
