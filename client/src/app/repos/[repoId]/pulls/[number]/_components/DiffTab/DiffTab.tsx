/* DiffTab — the PR's "Files changed" tab. Smart order (default, D12) groups the
   files by role from the server's Smart Diff; Original order is the flat
   `pr.files` list. Review findings render on their diff lines (D2: group
   structure + finding lines from useSmartDiff, finding records from the PR's
   reviews); two separate toggles show/hide GitHub comment threads and finding
   comments (D11b). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel, Button, Skeleton } from "@devdigest/ui";
import { DiffViewer, type DiffCommentApi, type DiffFindingApi, type OpenAllSignal } from "@/components/diff-viewer";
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
}

export function DiffTab({ prId, filesCount, files, canComment }: DiffTabProps) {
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

  const originalList = (
    <DiffViewer
      files={files}
      commenting={commenting}
      findings={findingApi}
      filesWithFindings={filesWithFindings}
      openAll={flatOpenAll}
    />
  );

  // Smart order: groups once loaded (kept during background refetches); a failed
  // load falls back to the Original list with a retry; no PR id yet → Original.
  const showsFlatList =
    order === "original" || !prId || smart.data?.groups.length === 0 || (!smart.data && smart.isError);
  let body: React.ReactNode;
  if (order === "original" || !prId || smart.data?.groups.length === 0) {
    body = originalList;
  } else if (smart.data) {
    body = (
      <div style={s.groups}>
        {smart.data.groups.map((group) => (
          <SmartDiffGroup
            key={group.role}
            role={group.role}
            fileCount={group.files.length}
            findingFileCount={findingFileCount(group)}
            defaultOpen={!COLLAPSED_ROLES.has(group.role)}
          >
            {(openAll) => (
              <DiffViewer
                files={joinGroupFiles(group, files)}
                commenting={commenting}
                findings={findingApi}
                filesWithFindings={filesWithFindings}
                openAll={openAll}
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
