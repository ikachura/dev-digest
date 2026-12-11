/**
 * Pure Smart Diff builder (specs/hw03-smart-diff.md D3–D6, D9): picks the latest
 * review per agent, collects finding lines per file and groups the PR's files by role.
 * No HTTP/DB imports — the service feeds it plain data from the repository.
 */
import type { SmartDiff, SmartDiffFile, SmartDiffRole } from '@devdigest/shared';
import { classifyFile } from './classify.domain.js';
import { ROLE_ORDER } from './constants.js';

export interface ReviewRef {
  id: string;
  agentId: string | null;
  createdAt: Date;
}

export interface FindingRef {
  file: string;
  startLine: number;
  dismissedAt: Date | null;
}

export interface FileStat {
  path: string;
  additions: number;
  deletions: number;
}

/**
 * The "current picture" of a PR: the newest review of each agent (key
 * `agentId ?? 'review:' + id`, so agent-less reviews each count on their own);
 * newest `createdAt` wins, ties go to the larger id. Callers pass `kind='review'`
 * rows only. The input is sorted here, its order is not trusted.
 *
 * Keep in sync with the same rule in `server/src/modules/pulls/routes.ts` (PR-list
 * findings_summary, ~L125-145) and `client/src/components/findings/summary.ts`
 * (`latestReviewPerAgent`).
 */
export function latestReviewIds(reviews: ReviewRef[]): string[] {
  const sorted = [...reviews].sort((a, b) => {
    const d = b.createdAt.getTime() - a.createdAt.getTime();
    if (d !== 0) return d;
    return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
  });
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const r of sorted) {
    const key = r.agentId ?? `review:${r.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    ids.push(r.id);
  }
  return ids;
}

/** Start lines of active (non-dismissed) findings per file path, sorted ascending and unique. */
export function findingLinesByFile(findings: FindingRef[]): Map<string, number[]> {
  const sets = new Map<string, Set<number>>();
  for (const f of findings) {
    if (f.dismissedAt != null) continue;
    let set = sets.get(f.file);
    if (!set) sets.set(f.file, (set = new Set()));
    set.add(f.startLine);
  }
  const out = new Map<string, number[]>();
  for (const [file, set] of sets) out.set(file, [...set].sort((a, b) => a - b));
  return out;
}

/**
 * Groups files by role in ROLE_ORDER, empty groups omitted (D5); files keep their
 * input order inside a group (D6). Findings on paths that are not in `files` are
 * ignored. `split_suggestion` is a stub (D9).
 */
export function buildSmartDiff(files: FileStat[], findings: FindingRef[]): SmartDiff {
  const lines = findingLinesByFile(findings);
  const buckets = new Map<SmartDiffRole, SmartDiffFile[]>(ROLE_ORDER.map((r) => [r, []]));
  let totalLines = 0;
  for (const f of files) {
    totalLines += f.additions + f.deletions;
    buckets.get(classifyFile(f.path))!.push({
      path: f.path,
      additions: f.additions,
      deletions: f.deletions,
      finding_lines: lines.get(f.path) ?? [],
    });
  }
  return {
    groups: ROLE_ORDER.flatMap((role) => {
      const groupFiles = buckets.get(role)!;
      return groupFiles.length > 0 ? [{ role, files: groupFiles }] : [];
    }),
    split_suggestion: { too_big: false, total_lines: totalLines, proposed_splits: [] },
  };
}
