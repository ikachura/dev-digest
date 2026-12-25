/* RepoDocuments — the documents of one repository for one agent or skill: rows,
   filter, totals, limit warning and version. Every change autosaves the full
   ordered list of paths (see useOrderedIds and useSetDocuments). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState } from "@devdigest/ui";
import {
  useDocumentAttachments,
  useProjectContext,
  useSetDocuments,
} from "../../../../../lib/hooks/project-context";
import { useOrderedIds } from "../../../../../lib/hooks/useOrderedIds";
import { useToast } from "../../../../../lib/toast";
import { ContextVersionBar } from "../../../ContextVersionBar";
import type { ContextDocumentsPanelProps } from "../../ContextDocumentsPanel";
import { buildRows, filterRows } from "../../helpers";
import { DocumentPreview } from "../DocumentPreview";
import { DocumentRow } from "../DocumentRow";
import { LimitWarning } from "../LimitWarning";
import { LoadingRows, PanelFrame } from "../PanelFrame";
import { s } from "./styles";

export function RepoDocuments({
  repoId,
  owner,
  title,
  hint,
  counter,
  renderFooter,
}: ContextDocumentsPanelProps & { repoId: string }) {
  const t = useTranslations("context.panel");
  const toast = useToast();
  const listQ = useProjectContext(repoId);
  const attachmentsQ = useDocumentAttachments(owner, repoId);
  const { mutate } = useSetDocuments(owner, repoId, {
    onError: (err) => toast.error(t("saveError", { message: err.message })),
  });
  const [query, setQuery] = React.useState("");
  const [preview, setPreview] = React.useState<{ path: string; opener: HTMLElement } | null>(null);
  const closePreview = React.useCallback(() => setPreview(null), []);

  const attached = attachmentsQ.data?.attached;
  const savedPaths = React.useMemo(() => (attached ?? []).map((d) => d.path), [attached]);
  const order = useOrderedIds({
    savedIds: savedPaths,
    onSave: mutate,
    movedMessage: ({ id, position, total }) => t("moved", { path: id, position, total }),
  });

  const list = listQ.data;
  const attachments = attachmentsQ.data;
  if (!list || !attachments) {
    // Only a failed first load blocks the panel: a failed background refetch keeps the rows.
    const error = (!list && listQ.error) || (!attachments && attachmentsQ.error) || null;
    const retry = () => {
      if (listQ.isError) listQ.refetch();
      if (attachmentsQ.isError) attachmentsQ.refetch();
    };
    return (
      <PanelFrame title={title} hint={hint}>
        {error ? <ErrorState title={t("loadErrorTitle")} body={error.message} onRetry={retry} /> : <LoadingRows />}
      </PanelFrame>
    );
  }

  const filtering = query.trim() !== "";
  const rows = buildRows(list.documents, attachments, order.ids);
  const shown = filterRows(rows, query);
  const missing = attachments.attached.filter((d) => d.status === "not_found").length;

  return (
    <PanelFrame
      title={title}
      counter={counter({ attached: order.ids.length, total: list.total + missing })}
      filter={rows.length > 0 ? { value: query, onChange: setQuery } : undefined}
      hint={filtering ? t("filterHint") : hint}
    >
      {!list.has_clone && <EmptyState icon="GitBranch" title={t("noCloneTitle")} body={t("noCloneBody")} />}
      {list.has_clone && list.total === 0 && (
        <EmptyState
          icon="FileText"
          title={t("noDocumentsTitle")}
          body={t("noDocumentsBody", { folders: list.folders.map((f) => `${f}/`).join(", ") })}
        />
      )}
      {rows.length > 0 && shown.length === 0 && (
        <div style={s.noMatches}>{t("noMatches", { query: query.trim() })}</div>
      )}
      {shown.length > 0 && (
        <div style={s.list} role="list" aria-label={t("listLabel")}>
          {shown.map((row) => (
            <DocumentRow
              key={row.key}
              row={row}
              onToggle={(checked) => order.toggle(row.doc.path, checked)}
              onPreview={(opener) => setPreview({ path: row.doc.path, opener })}
              reorder={
                row.kind === "own"
                  ? {
                      disabled: filtering,
                      dragging: order.drag.activeId === row.doc.path,
                      handleRef: order.registerHandle(row.doc.path),
                      onMove: (delta) => order.move(row.doc.path, delta),
                      onDragStart: () => order.drag.start(row.doc.path),
                      onDragOver: () => order.drag.over(row.doc.path),
                      onDragEnd: order.drag.end,
                    }
                  : undefined
              }
            />
          ))}
        </div>
      )}
      {list.hidden > 0 && (
        <p style={s.note}>{t("hidden", { count: list.hidden, shown: list.documents.length })}</p>
      )}
      <LimitWarning overLimit={attachments.over_limit} limit={attachments.token_limit} />
      <div style={s.footer}>
        <span className="mono" style={s.tokens}>
          {t("tokens", { count: attachments.total_tokens })}
        </span>
        <span style={s.untrusted}>
          {t.rich("untrustedNote", { code: (chunks) => <code className="mono">{chunks}</code> })}
        </span>
      </div>
      {list.has_clone && <ContextVersionBar repoId={repoId} version={list.version} />}
      {renderFooter?.(order.ids)}
      <div aria-live="polite" style={s.srOnly}>
        {order.announcement}
      </div>
      {preview && (
        <DocumentPreview repoId={repoId} path={preview.path} opener={preview.opener} onClose={closePreview} />
      )}
    </PanelFrame>
  );
}
