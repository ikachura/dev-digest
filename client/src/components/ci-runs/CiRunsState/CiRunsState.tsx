/* CiRunsState — first load, first-load error, "could not refresh" and unreadable
   repositories around the loaded CI runs. Empty states belong to CiRunsTable. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import type { CiRunsView } from "@devdigest/shared";
import { ReadFailures } from "../ReadFailures";
import { s } from "../styles";

interface CiRunsStateProps {
  query: { data: CiRunsView | undefined; isError: boolean; refetch: () => unknown };
  children: (data: CiRunsView) => React.ReactNode;
}

export function CiRunsState({ query, children }: CiRunsStateProps) {
  const t = useTranslations("ci.runs");
  const { data, isError, refetch } = query;

  // `data` first: isError is also true when only a later read failed.
  if (data) {
    return (
      <>
        {isError && (
          <div role="alert" style={s.notice}>
            {t("notRefreshed")}
          </div>
        )}
        <ReadFailures failures={data.read_failures} />
        {children(data)}
      </>
    );
  }
  if (isError) {
    return (
      <ErrorState
        title={t("errorTitle")}
        body={t("errorBody")}
        retryLabel={t("retry")}
        onRetry={() => void refetch()}
      />
    );
  }
  return (
    <div role="status" style={s.loading}>
      <span style={s.srOnly}>{t("loading")}</span>
      <Skeleton height={48} />
      <Skeleton height={48} />
      <Skeleton height={48} />
    </div>
  );
}
