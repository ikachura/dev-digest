"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useDeleteEvalCase } from "@/lib/hooks/eval-cases";

export interface CaseToDelete {
  id: string;
  name: string;
}

interface DeleteCaseDialogProps {
  target: CaseToDelete;
  onDeleted: () => void;
  onClose: () => void;
}

/** Nothing is deleted before the confirmation; Cancel gives the focus back. */
export function DeleteCaseDialog({ target, onDeleted, onClose }: DeleteCaseDialogProps) {
  const t = useTranslations("agents.evals.confirm");
  const remove = useDeleteEvalCase();
  // Read while rendering: the dialog's `autoFocus` moves the focus before any effect.
  const [opener] = React.useState(() => document.activeElement);

  const cancel = () => {
    onClose();
    if (opener instanceof HTMLElement) opener.focus();
  };

  return (
    <ConfirmDialog
      title={t("title")}
      body={t("body", { name: target.name })}
      confirmLabel={t(remove.isPending ? "deleting" : "delete")}
      danger
      pending={remove.isPending}
      error={remove.error ? t("error", { message: remove.error.message }) : null}
      onConfirm={() => remove.mutate(target.id, { onSuccess: onDeleted })}
      onCancel={cancel}
    />
  );
}
