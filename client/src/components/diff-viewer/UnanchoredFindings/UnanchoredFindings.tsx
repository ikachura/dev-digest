/* UnanchoredFindings — footer block of a file card for findings whose line is
   not part of this file's patch (or the file has no patch), so none is lost. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { FindingRecord } from "@devdigest/shared";
import { cs } from "../comments";
import type { DiffFindingApi } from "../findings";
import { FindingComment } from "../FindingComment";

export function UnanchoredFindings({
  findings,
  findingApi,
}: {
  findings: FindingRecord[];
  findingApi: DiffFindingApi;
}) {
  const t = useTranslations("prReview");
  if (findings.length === 0) return null;
  return (
    <section style={cs.outdatedWrap} aria-label={t("smartDiff.notInPatchTitle")}>
      <span style={cs.outdatedTitle}>{t("smartDiff.notInPatchTitle")}</span>
      <span style={cs.hint}>{t("smartDiff.notInPatchHint")}</span>
      {findings.map((f) => (
        <FindingComment
          key={f.id}
          finding={f}
          pending={findingApi.pendingId === f.id}
          onAction={(action) => findingApi.onAction(f.id, action)}
        />
      ))}
    </section>
  );
}
