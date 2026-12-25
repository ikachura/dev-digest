/* DocumentPane — one document, read-only, with the number of agents that use it. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import { DocumentView } from "../../../../../../../../components/project-context/DocumentView";
import { useContextDocument } from "../../../../../../../../lib/hooks/project-context";
import { s } from "./styles";

export function DocumentPane({ repoId, path }: { repoId: string; path: string }) {
  const t = useTranslations("context");
  const { data, error, refetch } = useContextDocument(repoId, path);
  return (
    <>
      <header style={s.header}>
        <h1 className="mono" style={s.h1}>
          {path}
        </h1>
        {data && <span style={s.usedBy}>{t("page.usedBy", { count: data.used_by_agents })}</span>}
      </header>
      <div style={s.body}>
        {data ? (
          <DocumentView document={data} />
        ) : error ? (
          <ErrorState title={t("document.loadErrorTitle")} body={error.message} onRetry={() => refetch()} />
        ) : (
          <div role="status" aria-busy="true" aria-label={t("document.loading")}>
            <Skeleton height={200} />
          </div>
        )}
      </div>
    </>
  );
}
