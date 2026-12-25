/* ProjectContextView — /repos/:repoId/context. Read-only browser of the
   documents found in the repository's local clone (SPEC-01): list on the left,
   the selected document (the first one until the user picks another) on the
   right.
   States: unknown repository · loading · load error · no clone · no documents. */
"use client";

import React from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "../../../../../../components/app-shell";
import { ContextVersionBar } from "../../../../../../components/project-context/ContextVersionBar";
import { RepoNotFound } from "../../../../../../components/repo-not-found";
import { useProjectContext } from "../../../../../../lib/hooks/project-context";
import { useActiveRepo, useRepoNotFound } from "../../../../../../lib/repo-context";
import { DocumentList } from "./_components/DocumentList";
import { DocumentPane } from "./_components/DocumentPane";
import { s } from "./styles";

export function ProjectContextView() {
  const t = useTranslations("context");
  const { repoId } = useParams<{ repoId: string }>();
  const { activeRepo } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);

  const crumb = [
    ...(activeRepo ? [{ label: activeRepo.full_name, mono: true }] : []),
    { label: t("title") },
  ];

  return (
    <AppShell crumb={crumb}>
      {/* Keyed: another repository starts with its own first document. */}
      {repoNotFound ? <RepoNotFound /> : <Documents key={repoId} repoId={repoId} />}
    </AppShell>
  );
}

function Documents({ repoId }: { repoId: string }) {
  const t = useTranslations("context.panel");
  const listQ = useProjectContext(repoId);
  const [picked, setPicked] = React.useState<string | null>(null);
  const list = listQ.data;

  // Only a failed first load blocks the page: a failed background refetch keeps the list.
  if (!list) {
    if (listQ.error) {
      return <ErrorState title={t("loadErrorTitle")} body={listQ.error.message} onRetry={() => listQ.refetch()} />;
    }
    return (
      <div style={s.loading} role="status" aria-busy="true" aria-label={t("loading")}>
        <Skeleton height={32} width="30%" />
        <Skeleton height={240} />
      </div>
    );
  }
  if (!list.has_clone) {
    return <EmptyState icon="GitBranch" title={t("noCloneTitle")} body={t("noCloneBody")} />;
  }

  // A picked document that a refresh removed falls back to the first one.
  const selected = list.documents.find((d) => d.path === picked) ?? list.documents[0];

  return (
    <div style={s.page}>
      <div style={s.side}>
        <div style={s.scroll}>
          <DocumentList documents={list.documents} selected={selected?.path} onSelect={setPicked} />
          {list.hidden > 0 && (
            <p style={s.note}>{t("hidden", { count: list.hidden, shown: list.documents.length })}</p>
          )}
        </div>
        <div style={s.version}>
          <ContextVersionBar repoId={repoId} version={list.version} />
        </div>
      </div>
      <div style={s.main}>
        {selected ? (
          <DocumentPane key={selected.path} repoId={repoId} path={selected.path} />
        ) : (
          <EmptyState
            icon="FileText"
            title={t("noDocumentsTitle")}
            body={t("noDocumentsBody", { folders: list.folders.map((f) => `${f}/`).join(", ") })}
          />
        )}
      </div>
    </div>
  );
}
