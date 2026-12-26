/** The order of the PR list page, shared with every other place that lists PRs. */
export function sortPullsByUpdated<T extends { updated_at?: string | null }>(
  pulls: readonly T[],
  order: "newest" | "oldest",
): T[] {
  const time = (p: T) => Date.parse(p.updated_at ?? "") || 0;
  return [...pulls].sort((a, b) => (order === "oldest" ? time(a) - time(b) : time(b) - time(a)));
}
