/* DiffViewer — basic GitHub-style unified diff viewer. Renders real PrFile.patch
   (unified-diff text from the F1 API) as a list of collapsible FileCards.
   Optional inline comments (Files changed tab): hover a line → "+" → comment,
   posted live to GitHub; existing GitHub review comments render inline.
   Optional review findings: severity bar + label on the anchored line, finding
   comments under it, a not-in-patch block per file and a dot on the file header. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { PrFile } from "@/lib/types";
import { type DiffCommentApi } from "../comments";
import { type DiffFindingApi, type OpenAllSignal } from "../findings";
import { s } from "../styles";
import { FileCard } from "../FileCard";

export function DiffViewer({
  files,
  commenting,
  findings,
  filesWithFindings,
  openAll,
}: {
  files: PrFile[];
  commenting?: DiffCommentApi;
  findings?: DiffFindingApi;
  /** Paths that get the header dot; when omitted, derived from `findings`. */
  filesWithFindings?: ReadonlySet<string>;
  /** Expand / collapse every card (group header button). */
  openAll?: OpenAllSignal | null;
}) {
  const t = useTranslations("shell");
  if (!files || files.length === 0) {
    return <div style={s.empty}>{t("diffViewer.noChangedFiles")}</div>;
  }
  const findingPaths = filesWithFindings ?? new Set(findings?.findings.map((f) => f.file));
  return (
    <div style={s.list}>
      {files.map((f) => (
        <FileCard
          key={f.path}
          file={f}
          commenting={commenting}
          findings={findings}
          hasFindings={findingPaths.has(f.path)}
          openAll={openAll}
        />
      ))}
    </div>
  );
}
