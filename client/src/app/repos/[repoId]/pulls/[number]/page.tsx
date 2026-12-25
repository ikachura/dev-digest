/* PR Detail — /repos/:repoId/pulls/:number. F2 shell extended by A2 with:
   - Findings panel (VerdictBanner + FindingCards)
   - RunReviewDropdown (run all / a specific agent) + live SSE RunStatus
   - Basic file-by-file diff viewer in the Files tab
   Tab state lives in query (?tab), and so does the target of the Files changed
   tab (?file, ?line). */
"use client";

import React from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { ErrorState } from "@devdigest/ui";
import { AppShell } from "../../../../../components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PrDetailHeader } from "./_components/PrDetailHeader";
import { PrDetailSkeleton } from "./_components/PrDetailSkeleton";
import { OverviewTab } from "./_components/OverviewTab";
import { FindingsTab } from "./_components/FindingsTab";
import { DiffTab } from "./_components/DiffTab";
import { readDiffTarget } from "./helpers";
import RunTraceDrawer from "./_components/RunTraceDrawer";
import { usePullDetail, usePulls } from "../../../../../lib/hooks";
import { useQueryClient } from "@tanstack/react-query";
import { refreshPullsLists } from "@/lib/hooks/core";
import { intentKeys } from "@/lib/hooks/intent";
import { smartDiffKeys } from "@/lib/hooks/smart-diff";
import { usePrReviews, useCancelRun, usePrActiveRuns, usePrRuns, useDeleteRun } from "../../../../../lib/hooks/reviews";
import { useActiveRepo, useRepoNotFound } from "../../../../../lib/repo-context";
import { ApiError } from "../../../../../lib/api";
import { githubPrUrl } from "../../../../../lib/github-urls";
import type { FindingRecord } from "@devdigest/shared";

/**
 * Publishes the sticky PrDetailHeader height as `--pr-header-h` on the content
 * wrapper (its next sibling), so sticky elements inside a tab (Smart Diff group
 * headers) stick right below it. The header height varies (title wrap, stale
 * banner), hence a ResizeObserver rather than a constant.
 */
function useStickyHeaderOffset(contentRef: React.RefObject<HTMLDivElement | null>, active: boolean) {
  // Layout effect: the offset must be there before a tab scrolls to its target.
  React.useLayoutEffect(() => {
    const content = contentRef.current;
    const header = content?.previousElementSibling;
    if (!active || !content || !(header instanceof HTMLElement)) return;
    const update = () =>
      content.style.setProperty("--pr-header-h", `${Math.floor(header.getBoundingClientRect().height)}px`);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(header);
    return () => ro.disconnect();
  }, [contentRef, active]);
}

/**
 * Keeps the PR's stored files at its stored head commit. The PR list, which the
 * open page polls, stores a new head but no files; only GET /pulls/:id stores the
 * files. So a head that the page has not read the detail for is read once: also
 * when GitHub answers with a still newer head, or when the read fails.
 * `filesPending` is true from the very render that brings such a head.
 */
function useFilesOfStoredHead(
  prId: string | null,
  storedHead: string | null,
  { data: pr, isFetching, refetch }: ReturnType<typeof usePullDetail>,
): { filesPending: boolean } {
  const qc = useQueryClient();
  // A read left from an earlier visit may have started before this head was stored.
  const [leftover] = React.useState(
    () => prId != null && qc.isFetching({ queryKey: ["pull", prId], exact: true }) > 0,
  );
  const [read, setRead] = React.useState<{ prId: string; head: string } | null>(null);
  const known = prId != null && storedHead != null && (read?.prId !== prId || read.head !== storedHead);
  // On opening: the page has just started a read itself, or the cached detail has this head.
  const covered =
    known && read?.prId !== prId && (isFetching ? !leftover : pr?.head_sha === storedHead);
  if (covered) setRead({ prId, head: storedHead });
  const due = known && !covered && pr != null;

  React.useEffect(() => {
    // One after the other: the server replaces the stored files in every read.
    if (!due || isFetching || prId == null || storedHead == null) return;
    void refetch({ cancelRefetch: false });
    setRead({ prId, head: storedHead });
  }, [due, isFetching, prId, storedHead, refetch]);

  return { filesPending: isFetching || due };
}

/**
 * The file groups of Files changed are made on the server from the stored files, so
 * every read of the PR detail makes them old. Returns false until they are asked for
 * again: a target of the page address must not be judged against the old ones.
 */
function useGroupsFollowFiles(prId: string | null, detailUpdatedAt: number): boolean {
  const qc = useQueryClient();
  const [followed, setFollowed] = React.useState(detailUpdatedAt);
  React.useEffect(() => {
    if (prId == null || followed === detailUpdatedAt) return;
    let active = true;
    const filter = { queryKey: smartDiffKeys.detail(prId), exact: true };
    void (async () => {
      // A request that is on its way may have read the old files. Not on the first
      // load: the tab, and its request, came after it.
      if (followed !== 0) await qc.cancelQueries(filter);
      void qc.invalidateQueries(filter);
      if (active) setFollowed(detailUpdatedAt);
    })();
    return () => {
      active = false;
    };
  }, [qc, prId, followed, detailUpdatedAt]);
  return followed === detailUpdatedAt;
}

export default function PRDetailPage() {
  const params = useParams<{ repoId: string; number: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const { repoId, number } = params;
  const { activeRepo } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);
  // The route is keyed by PR number, but every PR API is keyed by the row's
  // uuid — resolve number → uuid via the (cached) pulls list before fetching.
  const { data: pulls, isLoading: pullsLoading } = usePulls(repoId);
  const listed = pulls?.find((p) => p.number === Number(number));
  const prId = listed?.id ?? null;
  const storedHeadSha = listed?.head_sha ?? null;
  const detail = usePullDetail(prId);
  const { data: pr, isLoading: detailLoading, error, refetch } = detail;
  const { filesPending } = useFilesOfStoredHead(prId, storedHeadSha, detail);
  const groupsFollow = useGroupsFollowFiles(prId, detail.dataUpdatedAt);

  const isLoading = pullsLoading || (prId != null && detailLoading);
  const { data: reviews, refetch: refetchReviews } = usePrReviews(prId);

  // Live run tracking is SERVER-SOURCED (agent_runs status='running'): survives
  // navigation AND reload, and self-clears via polling when runs finish.
  const qc = useQueryClient();
  const { data: activeRuns } = usePrActiveRuns(prId);
  const { data: prRuns } = usePrRuns(prId);
  const deleteRun = useDeleteRun(prId);
  const tRuns = useTranslations("prReview.deleteRun");
  // Run to delete from history, asked in the app's ConfirmDialog.
  const [runToDelete, setRunToDelete] = React.useState<string | null>(null);
  const liveRunIds = (activeRuns ?? []).map((r) => r.run_id);
  const reviewRunning = liveRunIds.length > 0;
  const cancel = useCancelRun();
  const invalidateActiveRuns = () => {
    if (prId) qc.invalidateQueries({ queryKey: ["pr-active-runs", prId] });
  };
  // When a run settles (done OR failed) refresh the full run history too, so a
  // just-failed run shows up in "Run history" immediately — no page reload.
  const invalidateRunHistory = () => {
    if (prId) qc.invalidateQueries({ queryKey: ["pr-runs", prId] });
  };

  const tab = search.get("tab") ?? "overview";
  const contentRef = React.useRef<HTMLDivElement>(null);
  useStickyHeaderOffset(contentRef, !!pr);
  const traceRunId = search.get("trace");
  const setParam = (key: string, val: string | null) => {
    const sp = new URLSearchParams(search.toString());
    if (val == null) sp.delete(key);
    else sp.set(key, val);
    router.replace(`/repos/${repoId}/pulls/${number}${sp.toString() ? `?${sp.toString()}` : ""}`);
  };
  // The target belongs to the link that set it: switching tabs by hand drops it,
  // and a click on the open tab changes nothing.
  const setTab = (t: string) => {
    if (t === tab) return;
    const sp = new URLSearchParams(search.toString());
    sp.set("tab", t);
    sp.delete("file");
    sp.delete("line");
    router.replace(`/repos/${repoId}/pulls/${number}?${sp.toString()}`);
  };

  // Reviews come newest-first; each is its own run (grouped into accordions).
  const runs = reviews ?? [];
  const allFindings: FindingRecord[] = React.useMemo(
    () => runs.flatMap((r) => r.findings),
    [reviews],
  );
  const lethalTrifecta = allFindings.filter((f) => f.kind === "lethal_trifecta");
  const findingsCount = allFindings.length;

  const repoName = activeRepo?.full_name ?? repoId;
  // The real "owner/repo" (null until the repo is loaded) — used to build
  // github.com deep-links for the header and finding file references.
  const repoFullName = activeRepo?.full_name ?? null;
  const crumb = [
    { label: repoName, mono: true, href: `/repos/${repoId}/pulls` },
    { label: "Pull Requests", href: `/repos/${repoId}/pulls` },
    { label: `#${number}`, mono: true },
  ];

  // Stale/unknown :repoId → friendly empty state instead of a 404 error.
  if (repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }

  if (isLoading) {
    return (
      <AppShell crumb={crumb}>
        <PrDetailSkeleton />
      </AppShell>
    );
  }

  // Only a failed first load: after a failed refresh the loaded PR stays on screen.
  if (!pr) {
    return (
      <AppShell crumb={crumb}>
        <ErrorState
          fullScreen
          title="Couldn't load this pull request"
          body={error instanceof ApiError ? error.message : `PR #${number} could not be loaded.`}
          onRetry={() => refetch()}
        />
      </AppShell>
    );
  }

  return (
    <AppShell crumb={crumb}>
      <PrDetailHeader
        pr={pr}
        prId={prId}
        tab={tab}
        findingsCount={findingsCount}
        githubUrl={repoFullName ? githubPrUrl(repoFullName, pr.number) : null}
        onSetTab={setTab}
        onRunStart={() => setTab("findings")}
        onRunsStarted={() => invalidateActiveRuns()}
      />

      <div ref={contentRef} style={{ padding: "24px 32px 44px", display: "flex", flexDirection: "column", gap: 24, maxWidth: 1080, margin: "0 auto" }}>
        {tab === "overview" && (
          <OverviewTab
            prId={prId}
            prPath={`/repos/${repoId}/pulls/${number}`}
            prBody={pr.body}
            // Not pr.head_sha: that is the live GitHub head, the brief is compared with the stored one.
            storedHeadSha={storedHeadSha}
            latestReview={runs[0] ?? null}
            repoId={repoId}
            repoFullName={repoFullName}
            headSha={pr.head_sha}
            // GET /pulls/:id rewrites the stored file list: read the map, or make a brief, only after it settled.
            filesReady={!filesPending}
            hasClone={activeRepo?.clone_path != null}
          />
        )}

        {tab === "findings" && (
          <FindingsTab
            prId={prId}
            liveRunIds={liveRunIds}
            reviewRunning={reviewRunning}
            lethalTrifecta={lethalTrifecta}
            runs={runs}
            prRuns={prRuns}
            prCommits={pr.commits}
            repoFullName={repoFullName}
            headSha={pr.head_sha}
            cancelMutation={cancel}
            onOpenTrace={(id) => setParam("trace", id)}
            onDelete={(id) => {
              deleteRun.reset();
              setRunToDelete(id);
            }}
            onRunDone={() => {
              invalidateActiveRuns();
              invalidateRunHistory();
              refetchReviews();
              // The PR list's Cost / Findings / Score just changed — refresh the cached
              // list now so going back to it doesn't flash the previous numbers.
              void refreshPullsLists(qc);
              // Run pre-work may have (re)derived the PR intent — refresh the Overview card.
              if (prId) qc.invalidateQueries({ queryKey: intentKeys.detail(prId) });
              // New findings move the Smart Diff dots / group ● N on the Files changed tab.
              if (prId) qc.invalidateQueries({ queryKey: smartDiffKeys.detail(prId) });
            }}
          />
        )}

        {tab === "diff" && (
          <DiffTab
            prId={prId}
            filesCount={pr.files_count}
            files={pr.files}
            canComment={pr.status === "open"}
            target={readDiffTarget(search)}
            filesSettled={!filesPending && groupsFollow}
          />
        )}
      </div>

      {prId && traceRunId && (
        <RunTraceDrawer
          runId={traceRunId}
          prNumber={pr.number}
          findings={runs.find((r) => r.run_id === traceRunId)?.findings ?? []}
          agentName={runs.find((r) => r.run_id === traceRunId)?.agent_name ?? null}
          onClose={() => setParam("trace", null)}
        />
      )}
      {runToDelete && (
        <ConfirmDialog
          title={tRuns("title")}
          body={tRuns("body")}
          confirmLabel={deleteRun.isPending ? tRuns("deleting") : tRuns("confirm")}
          danger
          pending={deleteRun.isPending}
          error={deleteRun.error ? deleteRun.error.message : null}
          onCancel={() => setRunToDelete(null)}
          onConfirm={() => deleteRun.mutate(runToDelete, { onSuccess: () => setRunToDelete(null) })}
        />
      )}
    </AppShell>
  );
}
