"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel } from "@devdigest/ui";
import type { ReviewRecord } from "@devdigest/shared";
import { useBrief } from "@/lib/hooks/brief";
import { BlastCard } from "./_components/BlastCard";
import { BriefCard } from "./_components/BriefCard";
import { BriefRisks } from "./_components/BriefRisks";
import { IntentCard } from "./_components/IntentCard";
import { ReviewFocus } from "./_components/ReviewFocus";
import { s } from "./styles";

interface OverviewTabProps {
  prId: string | null;
  /** The PR page, `/repos/<id>/pulls/<number>`: the base of links into Files changed. */
  prPath: string;
  prBody: string | null | undefined;
  /** Head commit of the PR in the PR list. */
  storedHeadSha: string | null;
  /** The newest review of the PR, whatever its verdict. */
  latestReview: ReviewRecord | null;
  repoId: string;
  /** "owner/repo"; null until the repo is loaded (then GitHub links are plain text). */
  repoFullName: string | null;
  headSha: string;
  /** False while the PR detail, which stores the changed files, is or must be read. */
  filesReady: boolean;
  hasClone: boolean;
}

export function OverviewTab({ prId, prPath, prBody, storedHeadSha, latestReview, ...blast }: OverviewTabProps) {
  const t = useTranslations("brief");
  const query = useBrief(prId, storedHeadSha);
  const brief = query.data?.brief ?? null;
  return (
    <div style={s.stack}>
      {prId && (
        <BriefCard
          prId={prId}
          state={query.data}
          isLoading={query.isPending}
          onReload={() => void query.refetch()}
          filesReady={blast.filesReady}
          latestReview={latestReview}
        />
      )}
      <div style={s.cards}>
        <div style={s.column}>
          {/* Also while the brief is loading, so that two lists of risks never swap. */}
          <IntentCard prId={prId} hideRisks={brief != null || query.isPending} />
          {brief && <BriefRisks risks={brief.risks} leftOut={brief.left_out.risks} prPath={prPath} />}
        </div>
        <div style={s.cell}>
          {/* Keyed: expanded rows, view and rebuild state belong to one PR. */}
          <BlastCard key={prId} prId={prId} {...blast} />
        </div>
      </div>
      {brief && (
        <ReviewFocus
          items={brief.review_focus}
          leftOut={brief.left_out.review_focus}
          indexedSha={brief.indexed_sha}
          prPath={prPath}
        />
      )}
      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">{t("overview.description")}</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </div>
  );
}
