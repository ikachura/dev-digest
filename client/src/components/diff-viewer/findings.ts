/* Review-finding support for the DiffViewer (Files changed tab).
   Pure helpers + the API shape the viewer needs; no React. Findings are
   anchored on the NEW side of the diff at their start line (`RIGHT:${start_line}`),
   the same key space `comments.ts` uses for GitHub threads. */
import type { FindingRecord, Severity } from "@devdigest/shared";
import { SEVERITY_RANK } from "./constants";

/** What the viewer needs to render findings + accept/dismiss them. */
export interface DiffFindingApi {
  /** Active findings of the PR; the viewer filters them by file path. */
  findings: FindingRecord[];
  /** When false, finding comments and the not-in-patch block are hidden
      (the line severity bar/label and file dots stay). */
  show: boolean;
  /** Finding whose accept/dismiss request is in flight. */
  pendingId: string | null;
  onAction: (findingId: string, action: "accept" | "dismiss") => void;
}

/** Group-level "expand / collapse all files" request; a new `rev` re-applies it. */
export interface OpenAllSignal {
  open: boolean;
  rev: number;
}

/** `RIGHT:${start_line}` — the diff-line key a finding is anchored on. */
export function findingAnchorKey(f: Pick<FindingRecord, "start_line">): string {
  return `RIGHT:${f.start_line}`;
}

/**
 * Split findings into those whose anchor line is rendered (grouped by key) and
 * "unanchored" ones (line not in the patch, or no patch at all) that the file
 * card lists at the end, so nothing is silently dropped.
 */
export function partitionFindings(
  findings: FindingRecord[],
  renderedKeys: Set<string>,
): { matched: Map<string, FindingRecord[]>; unanchored: FindingRecord[] } {
  const matched = new Map<string, FindingRecord[]>();
  const unanchored: FindingRecord[] = [];
  for (const f of findings) {
    const key = findingAnchorKey(f);
    if (renderedKeys.has(key)) {
      const list = matched.get(key) ?? [];
      list.push(f);
      matched.set(key, list);
    } else {
      unanchored.push(f);
    }
  }
  return { matched, unanchored };
}

/** Highest severity among the findings (CRITICAL > WARNING > SUGGESTION), or null. */
export function topSeverity(findings: Pick<FindingRecord, "severity">[]): Severity | null {
  let top: Severity | null = null;
  for (const f of findings) {
    if (top === null || SEVERITY_RANK[f.severity] > SEVERITY_RANK[top]) top = f.severity;
  }
  return top;
}

/** Line range for display; `end` is null when the finding covers one line. */
export function findingLineRange(
  f: Pick<FindingRecord, "start_line" | "end_line">,
): { start: number; end: number | null } {
  return { start: f.start_line, end: f.end_line > f.start_line ? f.end_line : null };
}
