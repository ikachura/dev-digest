/* DocumentPreview — a document over the tab, rendered as markdown. Closes with
   ×, the backdrop or Esc, and gives focus back to the button that opened it. */
"use client";

import React from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { ErrorState, Modal, Skeleton } from "@devdigest/ui";
import { useContextDocument } from "../../../../../lib/hooks/project-context";
import { DocumentView } from "../../../DocumentView";
import { s } from "./styles";

export function DocumentPreview({
  repoId,
  path,
  opener,
  onClose,
}: {
  repoId: string;
  path: string;
  opener: HTMLElement;
  onClose: () => void;
}) {
  const t = useTranslations("context.document");
  const { data, error, refetch } = useContextDocument(repoId, path);
  const box = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    box.current?.querySelector("button")?.focus(); // the × button
    return () => opener.focus();
  }, [opener]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  let body: React.ReactNode;
  if (data) {
    body = <DocumentView document={data} />;
  } else if (error) {
    body = <ErrorState title={t("loadErrorTitle")} body={error.message} onRetry={() => refetch()} />;
  } else {
    body = (
      <div role="status" aria-busy="true" aria-label={t("loading")} style={s.loading}>
        <Skeleton height={20} width="40%" />
        <Skeleton height={14} />
        <Skeleton height={14} width="80%" />
      </div>
    );
  }

  return createPortal(
    <div ref={box}>
      <Modal title={<span className="mono">{path}</span>} onClose={onClose}>
        <div style={s.body}>{body}</div>
      </Modal>
    </div>,
    document.body,
  );
}
