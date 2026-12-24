"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel } from "@devdigest/ui";
import { BlastCard } from "./_components/BlastCard";
import { IntentCard } from "./_components/IntentCard";
import { s } from "./styles";

interface OverviewTabProps {
  prId: string | null;
  prBody: string | null | undefined;
  repoId: string;
  /** "owner/repo"; null until the repo is loaded (then GitHub links are plain text). */
  repoFullName: string | null;
  headSha: string;
  /** False while the PR detail is being (re)fetched. */
  filesReady: boolean;
  hasClone: boolean;
}

export function OverviewTab({ prId, prBody, ...blast }: OverviewTabProps) {
  const t = useTranslations("brief");
  return (
    <div style={s.stack}>
      <div style={s.cards}>
        <div style={s.cell}>
          <IntentCard prId={prId} />
        </div>
        <div style={s.cell}>
          {/* Keyed: expanded rows, view and rebuild state belong to one PR. */}
          <BlastCard key={prId} prId={prId} {...blast} />
        </div>
      </div>
      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">{t("overview.description")}</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </div>
  );
}
