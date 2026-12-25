/* DiffTab — the PR's "Files changed" tab. Smart order (default, D12) groups the
   files by role from the server's Smart Diff; Original order is the flat
   `pr.files` list. Review findings render on their diff lines (D2: group
   structure + finding lines from useSmartDiff, finding records from the PR's
   reviews); two separate toggles show/hide GitHub comment threads and finding
   comments (D11b). A target from the page address (SPEC-03) opens its group and
   file; it is judged and jumped to once, when no newer list is on its way. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, SectionLabel, Button, Skeleton } from "@devdigest/ui";
import {
  DiffViewer,
  type DiffCommentApi,
  type DiffFindingApi,
  type DiffTarget,
  type OpenAllSignal,
} from "@/components/diff-viewer";
import { usePrComments, useCreatePrComment, usePrReviews, useFindingAction } from "@/lib/hooks/reviews";
import { useSmartDiff } from "@/lib/hooks/smart-diff";
import { notify } from "@/lib/toast";
import type { PrFile } from "@devdigest/shared";
import { COLLAPSED_ROLES, DEFAULT_ORDER, SKELETON_ROWS, type DiffOrder } from "./constants";
import {
  diffStat,
  filesWithFindingsSet,
  findingFileCount,
  hasReviewRun,
  joinGroupFiles,
  prFileFindings,
} from "./helpers";
import { DiffOrderToggle } from "./_components/DiffOrderToggle";
import { SmartDiffGroup } from "./_components/SmartDiffGroup";
import { AllFilesToggle } from "./_components/AllFilesToggle";
import { s } from "./styles";

interface DiffTabProps {
  prId: string | null;
  filesCount: number;
  files: PrFile[];
  /** Inline commenting is offered only on open PRs (GitHub rejects otherwise). */
  canComment?: boolean;
  /** File (and line) the page address asks to open. */
  target: DiffTarget | null;
  /** False while `files` is being fetched again: the target is not judged yet. */
  filesSettled: boolean;
}

/** The target file is not in the list. The path comes from the address: plain text only. */
function FileNotInDiff({ path, claimReveal }: { path: string; claimReveal: () => boolean }) {
  const t = useTranslations("brief.diffTarget");
  const titleId = React.useId();
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!ref.current || !claimReveal()) return;
    ref.current.scrollIntoView({ block: "start" });
    ref.current.focus({ preventScroll: true });
  }, [claimReveal]);
  return (
    <div ref={ref} role="note" aria-labelledby={titleId} tabIndex={-1} style={s.notInDiff}>
      <Icon.AlertTriangle size={14} aria-hidden style={s.notInDiffIcon} />
      <div style={s.notInDiffText}>
        <span id={titleId} style={s.notInDiffTitle}>
          {t("fileNotInDiff")}
        </span>
        <span className="mono" style={s.notInDiffPath}>
          {path}
        </span>
      </div>
    </div>
  );
}

/** Another target starts the tab anew: its open states and its one jump belong to it. */
export function DiffTab(props: DiffTabProps) {
  const { target } = props;
  return <DiffTabContent key={target ? `${target.line ?? ""}:${target.file}` : ""} {...props} />;
}

function DiffTabContent({ prId, filesCount, files, canComment, target, filesSettled }: DiffTabProps) {
  const t = useTranslations("prReview");
  const { data: comments } = usePrComments(prId);
  const create = useCreatePrComment(prId);
  const { data: reviews } = usePrReviews(prId);
  const smart = useSmartDiff(prId);
  const action = useFindingAction();
  // GitHub comments and findings are both visible on open; each has its own toggle (D11b).
  const [showComments, setShowComments] = React.useState(true);
  const [showFindings, setShowFindings] = React.useState(true);
  const [order, setOrder] = React.useState<DiffOrder>(DEFAULT_ORDER);
  // Expand/collapse-all for the flat (Original order) list; alternates, starting with collapse.
  const [flatOpenAll, setFlatOpenAll] = React.useState<OpenAllSignal | null>(null);
  const flatNextOpen = flatOpenAll ? !flatOpenAll.open : false;

  const findings = prFileFindings(reviews, files);
  const filesWithFindings = filesWithFindingsSet(smart.data, findings);
  // Two separate visibility toggles (D11b): GitHub comment threads vs finding comments.
  const commentCount = comments?.length ?? 0;
  const stat = diffStat(files);

  const commenting: DiffCommentApi = {
    comments: comments ?? [],
    canComment: !!canComment && !!prId,
    showComments,
    posting: create.isPending,
    onSubmit: async (input) => {
      try {
        const res = await create.mutateAsync(input);
        setShowComments(true); // a just-posted comment shouldn't stay hidden
        return res;
      } catch (err) {
        notify.error(err instanceof Error ? err.message : t("smartDiff.commentPostFailed"));
        throw err;
      }
    },
  };

  const findingApi: DiffFindingApi = {
    findings,
    show: showFindings,
    pendingId: action.isPending ? (action.variables?.findingId ?? null) : null,
    onAction: (findingId, kind) => {
      if (prId) action.mutate({ findingId, action: kind, prId });
    },
  };

  // Smart order: groups once loaded (kept during background refetches); a failed
  // load falls back to the Original list with a retry; no PR id yet → Original.
  const showsFlatList =
    order === "original" || !prId || smart.data?.groups.length === 0 || (!smart.data && smart.isError);

  // The target is judged against the list on screen, but not before that list is up
  // to date. Once judged, later refreshes neither hide the answer nor jump again.
  const listShown = showsFlatList || !!smart.data; // false again while failed groups are retried
  const upToDate = filesSettled && !smart.isFetching && listShown;
  const [judged, setJudged] = React.useState(upToDate);
  if (upToDate && !judged) setJudged(true);
  const targetSettled = upToDate || judged;
  const jumped = React.useRef(false);
  const claimReveal = React.useCallback(() => {
    if (jumped.current) return false;
    jumped.current = true;
    return true;
  }, []);
  const targetRole = target
    ? smart.data?.groups.find((g) => g.files.some((f) => f.path === target.file))?.role
    : undefined;
  const targetListed = showsFlatList ? files.some((f) => f.path === target?.file) : targetRole !== undefined;
  const viewerTarget = { target, targetSettled, claimReveal };

  const originalList = (
    <DiffViewer
      files={files}
      commenting={commenting}
      findings={findingApi}
      filesWithFindings={filesWithFindings}
      openAll={flatOpenAll}
      {...viewerTarget}
    />
  );

  let body: React.ReactNode;
  if (order === "original" || !prId || smart.data?.groups.length === 0) {
    body = originalList;
  } else if (smart.data) {
    body = (
      <div style={s.groups}>
        {smart.data.groups.map((group) => (
          <SmartDiffGroup
            // Remounts (and opens) when the target joins the group with a later refresh.
            key={`${group.role}:${group.role === targetRole}`}
            role={group.role}
            fileCount={group.files.length}
            findingFileCount={findingFileCount(group)}
            defaultOpen={group.role === targetRole || !COLLAPSED_ROLES.has(group.role)}
          >
            {(openAll) => (
              <DiffViewer
                files={joinGroupFiles(group, files)}
                commenting={commenting}
                findings={findingApi}
                filesWithFindings={filesWithFindings}
                openAll={openAll}
                {...viewerTarget}
              />
            )}
          </SmartDiffGroup>
        ))}
      </div>
    );
  } else if (smart.isError) {
    body = (
      <>
        <div role="alert" style={s.errorNote}>
          <span>{t("smartDiff.loadError")}</span>
          <Button kind="ghost" size="sm" icon="RefreshCw" onClick={() => void smart.refetch()}>
            {t("smartDiff.retry")}
          </Button>
        </div>
        {originalList}
      </>
    );
  } else {
    body = (
      <div role="status" style={s.skeletons}>
        <span style={s.srOnly}>{t("smartDiff.loading")}</span>
        {Array.from({ length: SKELETON_ROWS }, (_, i) => (
          <Skeleton key={i} height={44} />
        ))}
      </div>
    );
  }

  return (
    <section>
      {target && targetSettled && listShown && !targetListed && (
        <FileNotInDiff path={target.file} claimReveal={claimReveal} />
      )}
      <SectionLabel
        icon="Code"
        right={
          <div style={s.headerRight}>
            {commentCount > 0 && (
              <Button
                kind="ghost"
                size="sm"
                icon={showComments ? "EyeOff" : "Eye"}
                onClick={() => setShowComments((v) => !v)}
              >
                {t(showComments ? "smartDiff.comments.hide" : "smartDiff.comments.show", { count: commentCount })}
              </Button>
            )}
            {findings.length > 0 && (
              <Button
                kind="ghost"
                size="sm"
                icon={showFindings ? "EyeOff" : "Eye"}
                onClick={() => setShowFindings((v) => !v)}
              >
                {t(showFindings ? "smartDiff.findings.hide" : "smartDiff.findings.show", { count: findings.length })}
              </Button>
            )}
            {showsFlatList && files.length > 0 && (
              <AllFilesToggle
                nextOpen={flatNextOpen}
                onToggle={() => setFlatOpenAll((prev) => ({ open: flatNextOpen, rev: (prev?.rev ?? 0) + 1 }))}
              />
            )}
            <DiffOrderToggle value={order} onChange={setOrder} />
          </div>
        }
      >
        {t("smartDiff.sectionTitle", { count: filesCount })}
        <span className="mono tnum" style={s.stat}>
          <span style={s.add}>+{stat.additions}</span> <span style={s.del}>−{stat.deletions}</span>
        </span>
      </SectionLabel>

      {reviews && !hasReviewRun(reviews) && <p style={s.hint}>{t("smartDiff.reviewNotRun")}</p>}

      {body}
    </section>
  );
}
