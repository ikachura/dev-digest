/* FileCard — one collapsible file in the diff: header (path, finding summary =
   severity-coloured dot + top-severity icon + count, +/- stat, comment count) and, when open, its parsed lines with anchored findings and
   comments, plus outdated comments and findings outside the patch. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, SEV } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import type { PrFile } from "@/lib/types";
import { AUTO_EXPAND_MAX_LINES, SEVERITY_COLOR } from "../constants";
import { parsePatch, type Line } from "../helpers";
import {
  buildThreads,
  keysForLine,
  lineKey,
  partitionThreads,
  type CommentThread,
  type DiffCommentApi,
} from "../comments";
import { partitionFindings, topSeverity, type DiffFindingApi, type OpenAllSignal } from "../findings";
import { s, chevronFor } from "../styles";
import { CodeLine } from "../CodeLine";
import { OutdatedComments } from "../OutdatedComments";
import { UnanchoredFindings } from "../UnanchoredFindings";

/** Threads anchored to a given parsed line (RIGHT=new, LEFT=old). */
function threadsForLine(ln: Line, matched: Map<string, CommentThread[]>): CommentThread[] {
  if (matched.size === 0) return [];
  const out: CommentThread[] = [];
  for (const key of keysForLine(ln)) {
    const list = matched.get(key);
    if (list) out.push(...list);
  }
  return out;
}

/** Findings anchored to a parsed line — new side only (`RIGHT:newNo`). */
function findingsForLine(
  ln: Line,
  matched: Map<string, FindingRecord[]>,
): FindingRecord[] | undefined {
  if (matched.size === 0 || (ln.kind !== "add" && ln.kind !== "ctx")) return undefined;
  const key = lineKey("RIGHT", ln.newNo);
  return key ? matched.get(key) : undefined;
}

/** Header finding summary: a dot in the top severity's colour, that severity's
    icon and the finding count. Mounts only for files with findings (needs
    prReview messages). Without loaded records (smart-diff says "has findings"
    but reviews are not in yet) only a neutral dot shows. */
function FindingSummary({ fileFindings }: { fileFindings: FindingRecord[] }) {
  const t = useTranslations("prReview");
  const top = topSeverity(fileFindings);
  const color = top ? SEVERITY_COLOR[top] : undefined;
  const I = top ? Icon[SEV[top].icon] : null;
  return (
    <span style={s.findingSummary}>
      <span
        role="img"
        aria-label={t("smartDiff.fileHasFindings")}
        style={color ? { ...s.findingDot, background: color } : s.findingDot}
      />
      {I && (
        <span
          className="tnum"
          aria-label={t("smartDiff.findingsCount", { count: fileFindings.length })}
          style={{ ...s.findingCount, color }}
        >
          <I size={12} aria-hidden />
          {fileFindings.length}
        </span>
      )}
    </span>
  );
}

export function FileCard({
  file,
  commenting,
  findings,
  hasFindings,
  defaultOpen,
  openAll,
}: {
  file: PrFile;
  commenting?: DiffCommentApi;
  findings?: DiffFindingApi;
  /** Shows the header dot. */
  hasFindings?: boolean;
  /** Initial open state (read on mount only); undefined → AUTO_EXPAND rule. */
  defaultOpen?: boolean;
  /** "Expand / collapse all files" from the group header; the latest one wins
      over `defaultOpen`, then the user can still toggle the card by hand. */
  openAll?: OpenAllSignal | null;
}) {
  const t = useTranslations("shell");
  const [open, setOpen] = React.useState(
    () =>
      openAll?.open ??
      defaultOpen ??
      (file.additions ?? 0) + (file.deletions ?? 0) <= AUTO_EXPAND_MAX_LINES,
  );
  // Apply each new expand/collapse-all request (rev changes) to a mounted card.
  const openAllRev = openAll?.rev;
  const openAllOpen = openAll?.open;
  React.useEffect(() => {
    if (openAllRev !== undefined && openAllOpen !== undefined) setOpen(openAllOpen);
  }, [openAllRev, openAllOpen]);
  const lines = React.useMemo(() => parsePatch(file.patch), [file.patch]);
  const renderedKeys = React.useMemo(() => {
    const keys = new Set<string>();
    for (const ln of lines) for (const k of keysForLine(ln)) keys.add(k);
    return keys;
  }, [lines]);

  // Group this file's comments into threads, then split into ones we can anchor
  // to a rendered line vs. "outdated" (GitHub dropped the line / it's not here).
  const comments = commenting?.comments;
  const { matched, outdated } = React.useMemo(() => {
    if (!comments) return { matched: new Map<string, CommentThread[]>(), outdated: [] };
    const fileThreads = buildThreads(comments.filter((c) => c.path === file.path));
    return partitionThreads(fileThreads, renderedKeys);
  }, [comments, file.path, renderedKeys]);

  // Same split for review findings: on a rendered new-side line vs. outside the patch.
  const allFindings = findings?.findings;
  const fileFindings = React.useMemo(
    () => (allFindings ? allFindings.filter((f) => f.file === file.path) : []),
    [allFindings, file.path],
  );
  const { matched: findingsByLine, unanchored } = React.useMemo(
    () => partitionFindings(fileFindings, renderedKeys),
    [fileFindings, renderedKeys],
  );

  const commentCount = commenting
    ? commenting.comments.filter((c) => c.path === file.path).length
    : 0;

  return (
    <div style={s.fileCard}>
      <div onClick={() => setOpen((o) => !o)} style={s.fileHeader}>
        <Icon.ChevronRight size={13} style={chevronFor(open)} />
        <Icon.FileText size={14} style={s.fileIcon} />
        <span style={s.filePathWrap}>
          <span className="mono" style={s.filePath}>
            {file.path}
          </span>
        </span>
        {hasFindings && <FindingSummary fileFindings={fileFindings} />}
        <span className="mono tnum" style={s.fileStat}>
          <span style={s.addText}>+{file.additions}</span>{" "}
          <span style={s.delText}>−{file.deletions}</span>
        </span>
        {commentCount > 0 && (
          <span
            style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "var(--text-muted)" }}
          >
            <Icon.MessageSquare size={12} />
            {commentCount}
          </span>
        )}
      </div>
      {open && (
        <div style={s.fileBody}>
          {lines.length === 0 ? (
            <div style={s.noDiff}>{t("diffViewer.noDiffText")}</div>
          ) : (
            lines.map((ln, i) => (
              <CodeLine
                key={i}
                ln={ln}
                path={file.path}
                threads={threadsForLine(ln, matched)}
                commenting={commenting}
                lineFindings={findingsForLine(ln, findingsByLine)}
                findingApi={findings}
              />
            ))
          )}
          {commenting && commenting.showComments && <OutdatedComments threads={outdated} />}
          {findings && findings.show && unanchored.length > 0 && (
            <UnanchoredFindings findings={unanchored} findingApi={findings} />
          )}
        </div>
      )}
    </div>
  );
}
