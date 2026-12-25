/* MetricsView — the loading, error and "could not be refreshed" states around the
   statistics of one period. Empty states belong to the views. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { UseQueryResult } from "@tanstack/react-query";
import { ErrorState, Skeleton } from "@devdigest/ui";
import { StatCardRow } from "../StatCardRow";
import { shared } from "../styles";
import { s } from "./styles";

interface MetricsViewProps<T> {
  query: Pick<UseQueryResult<T>, "data" | "isError" | "refetch">;
  children: (data: T) => React.ReactNode;
}

const CARDS = ["a", "b", "c", "d"];

export function MetricsView<T>({ query, children }: MetricsViewProps<T>) {
  const t = useTranslations("agentMetrics.state");
  const { data, isError, refetch } = query;

  // `data` first: isError is also true when only a refresh of loaded data failed.
  if (data !== undefined) {
    return (
      <>
        {isError && (
          <div role="alert" style={s.notice}>
            {t("notRefreshed")}
          </div>
        )}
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
      <span style={shared.srOnly}>{t("loading")}</span>
      <StatCardRow>
        {CARDS.map((key) => (
          <Skeleton key={key} height={110} />
        ))}
      </StatCardRow>
      <Skeleton height={260} />
    </div>
  );
}
