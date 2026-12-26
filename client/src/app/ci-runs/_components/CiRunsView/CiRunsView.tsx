/* CiRunsView — CI runs of all installed repositories (SPEC-09). It does not use the
   sidebar's PR list, so the app frame must not sync pull requests here. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { CiRunsState, CiRunsTable } from "@/components/ci-runs";
import { CI_RUNS_PAGE, useCiRuns, useRefreshCiRuns } from "@/lib/hooks/ci-runs";
import { s } from "./styles";

export function CiRunsView() {
  const t = useTranslations("ci.page");
  const [limit, setLimit] = React.useState(CI_RUNS_PAGE);
  const query = useCiRuns(null, limit);
  const refresh = useRefreshCiRuns();

  return (
    <AppShell crumb={[{ label: t("crumb") }]} syncPulls={false}>
      <div style={s.page}>
        <div style={s.header}>
          <div>
            <h1 style={s.h1}>{t("title")}</h1>
            <p style={s.subtitle}>{t("subtitle")}</p>
          </div>
          <Button
            kind="secondary"
            icon="RefreshCw"
            // During the first load there is nothing to refresh yet.
            disabled={!query.data}
            loading={refresh.isPending}
            onClick={() => refresh.mutate({ agentId: null, limit })}
          >
            {refresh.isPending ? t("refreshing") : t("refresh")}
          </Button>
        </div>
        <CiRunsState query={query}>
          {(data) => (
            <CiRunsTable
              runs={data.runs}
              hasInstallations={data.installations_total > 0}
              hasMore={data.has_more}
              loadingMore={query.isLoadingMore}
              onShowMore={() => setLimit((n) => n + CI_RUNS_PAGE)}
            />
          )}
        </CiRunsState>
      </div>
    </AppShell>
  );
}
