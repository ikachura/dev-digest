import type { MergedPulls, PrHistory } from '@devdigest/shared';

/**
 * Prior pull requests that touched the same files: merged before this one was merged
 * or closed (any merged one while it is open). Newest merge first.
 */
export function buildPrHistory(prNumber: number, merged: MergedPulls): PrHistory {
  const changed = new Set(merged.current.files);
  const until = merged.current.closed_at ? Date.parse(merged.current.closed_at) : Infinity;
  const earlier = merged.pulls.filter(
    (p) => p.number !== prNumber && Date.parse(p.merged_at) < until,
  );
  const history = earlier
    .map((p) => ({
      pr_number: p.number,
      title: p.title,
      merged_at: p.merged_at,
      author: p.author,
      files_overlap: [...new Set(p.files)].filter((f) => changed.has(f)).sort(),
      notes: '',
    }))
    .filter((p) => p.files_overlap.length > 0)
    .sort((a, b) => Date.parse(b.merged_at) - Date.parse(a.merged_at) || b.pr_number - a.pr_number);
  return { history, checked: earlier.length, truncated: merged.truncated, unavailable: null };
}

export function unavailablePrHistory(reason: NonNullable<PrHistory['unavailable']>): PrHistory {
  return { history: [], checked: null, truncated: null, unavailable: reason };
}
