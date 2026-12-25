/* ContextDocumentsPanel — which documents of the active repository an agent or
   a skill brings to the review prompt, and in what order (SPEC-01). Shared by
   both Context tabs. This part resolves the active repository; RepoDocuments
   shows and edits its documents. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState } from "@devdigest/ui";
import { useRepos } from "../../../lib/hooks/core";
import type { DocumentOwner } from "../../../lib/hooks/project-context";
import { useActiveRepo } from "../../../lib/repo-context";
import { LoadingRows, PanelFrame } from "./_components/PanelFrame";
import { RepoDocuments } from "./_components/RepoDocuments";

export interface ContextDocumentsPanelProps {
  owner: DocumentOwner;
  title: string;
  hint: React.ReactNode;
  /** Text of the counter badge; `total` = documents found plus own attachments not found. */
  counter: (counts: { attached: number; total: number }) => string;
  /** Extra block under the list; gets the attached paths in order. */
  renderFooter?: (attachedPaths: readonly string[]) => React.ReactNode;
}

export function ContextDocumentsPanel(props: ContextDocumentsPanelProps) {
  const { owner, title, hint } = props;
  const t = useTranslations("context.panel");
  const { activeRepo } = useActiveRepo();
  const repos = useRepos();

  // Keyed: another repo or owner starts clean, and a pending reorder is saved to the old one.
  if (activeRepo) return <RepoDocuments key={`${activeRepo.id}:${owner.kind}:${owner.id}`} repoId={activeRepo.id} {...props} />;

  let body: React.ReactNode;
  if (repos.data) {
    body = <EmptyState icon="Folder" title={t("noRepoTitle")} body={t("noRepoBody")} />;
  } else if (repos.error) {
    body = <ErrorState title={t("loadErrorTitle")} body={repos.error.message} onRetry={() => repos.refetch()} />;
  } else {
    body = <LoadingRows />;
  }
  return (
    <PanelFrame title={title} hint={hint}>
      {body}
    </PanelFrame>
  );
}
