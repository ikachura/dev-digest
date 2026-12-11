/* DiffTab helpers — pure joins between the Smart Diff (group structure +
   finding lines, server) and the PR's files / reviews (client). No React. */
import type { FindingRecord, PrFile, ReviewRecord, SmartDiff, SmartDiffGroup } from "@devdigest/shared";
import { latestReviewPerAgent, prFindings } from "@/components/findings/summary";

/** The group's files in group order, with the patch from the PR's files (null when missing). */
export function joinGroupFiles(group: SmartDiffGroup, files: PrFile[]): PrFile[] {
  const byPath = new Map(files.map((f) => [f.path, f]));
  return group.files.map((g) => ({
    path: g.path,
    additions: g.additions,
    deletions: g.deletions,
    patch: byPath.get(g.path)?.patch ?? null,
  }));
}

/** Files of the group that have at least one finding line (the header's ● N). */
export function findingFileCount(group: SmartDiffGroup): number {
  return group.files.filter((f) => f.finding_lines.length > 0).length;
}

/**
 * Paths that get the file dot. The Smart Diff's `finding_lines` are the source
 * when it is loaded; otherwise (loading / failed → Original fallback) the
 * client-filtered findings are (D2).
 */
export function filesWithFindingsSet(smart: SmartDiff | undefined, findings: FindingRecord[]): Set<string> {
  if (!smart) return new Set(findings.map((f) => f.file));
  const out = new Set<string>();
  for (const g of smart.groups) for (const f of g.files) if (f.finding_lines.length > 0) out.add(f.path);
  return out;
}

/**
 * Findings shown on the diff: latest review per agent, dismissed excluded
 * (`prFindings`, the same rule as the server's smart diff — D3), limited to
 * files that are part of the PR.
 */
export function prFileFindings(reviews: ReviewRecord[] | undefined, files: PrFile[]): FindingRecord[] {
  if (!reviews) return [];
  const paths = new Set(files.map((f) => f.path));
  return prFindings(reviews).filter((f) => paths.has(f.file));
}

/** True once any agent has produced a review for the PR. */
export function hasReviewRun(reviews: ReviewRecord[] | undefined): boolean {
  return latestReviewPerAgent(reviews ?? []).length > 0;
}

/** Sum of additions / deletions over the PR's files (header stat). */
export function diffStat(files: PrFile[]): { additions: number; deletions: number } {
  let additions = 0;
  let deletions = 0;
  for (const f of files) {
    additions += f.additions;
    deletions += f.deletions;
  }
  return { additions, deletions };
}
