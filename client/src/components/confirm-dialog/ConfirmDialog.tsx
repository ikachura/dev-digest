/* ConfirmDialog — the app's own confirmation modal (instead of window.confirm).
   Rendered in a portal so a card's opacity or click handler never reaches it.
   Cancel: the Cancel button, ×, the backdrop or Esc. */
"use client";

import React from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Button, Modal } from "@devdigest/ui";
import { s } from "./styles";

export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  danger = false,
  pending = false,
  error,
  onConfirm,
  onCancel,
}: {
  title: string;
  body: React.ReactNode;
  confirmLabel: string;
  /** Red confirm button (deletes and other irreversible actions). */
  danger?: boolean;
  pending?: boolean;
  /** Shown under the body when the action failed. */
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("common.actions");
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !pending) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel, pending]);

  if (typeof document === "undefined") return null;
  return createPortal(
    // React events still bubble through portals: keep them away from the opener.
    <div onClick={(e) => e.stopPropagation()}>
      <Modal
        width={460}
        title={title}
        onClose={pending ? undefined : onCancel}
        footer={
          <div style={s.footer}>
            {/* A destructive action never gets the initial focus: Enter right after
                opening must not delete. */}
            <Button kind="secondary" onClick={onCancel} disabled={pending} autoFocus={danger}>
              {t("cancel")}
            </Button>
            <Button kind={danger ? "danger" : "primary"} onClick={onConfirm} disabled={pending} autoFocus={!danger}>
              {confirmLabel}
            </Button>
          </div>
        }
      >
        <div style={s.body}>
          {body}
          {error && (
            <div role="alert" style={s.error}>
              {error}
            </div>
          )}
        </div>
      </Modal>
    </div>,
    document.body,
  );
}
