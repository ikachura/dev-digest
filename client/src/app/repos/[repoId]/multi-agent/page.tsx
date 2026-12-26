/* Route: /repos/:repoId/multi-agent (Global → Multi-Agent Review). Shows no view of
   its own: it moves on to the latest run of the repository, or to the Configure page
   when there is none (SPEC-08 AC-15). */
"use client";

import React from "react";
import { useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { ApiError } from "@/lib/api";
import { useLatestMultiAgentRun } from "@/lib/hooks/multi-agent";

export default function MultiAgentPage() {
  const t = useTranslations("prReview.configureRun");
  const { repoId } = useParams<{ repoId: string }>();
  const router = useRouter();
  const latest = useLatestMultiAgentRun({ repoId });
  // Only an answer read after this page opened: a cached id may be an old one.
  const fresh = latest.isSuccess && latest.isFetchedAfterMount && !latest.isFetching;
  const id = latest.data?.id;

  React.useEffect(() => {
    if (fresh) router.replace(`/repos/${repoId}/multi-agent/${id ?? "configure"}`);
  }, [fresh, id, repoId, router]);

  return (
    <AppShell crumb={[{ label: t("root") }]}>
      {latest.isError && !latest.isFetching ? (
        <ErrorState
          title={t("errorTitle")}
          body={latest.error instanceof ApiError ? latest.error.message : t("errorBody")}
          onRetry={() => void latest.refetch()}
        />
      ) : (
        <div role="status" aria-label={t("loading")} style={{ padding: "24px 32px" }}>
          <Skeleton height={120} />
        </div>
      )}
    </AppShell>
  );
}
