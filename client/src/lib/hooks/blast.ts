/* hooks/blast.ts — React Query hook for the Blast radius (HW04): the symbols a
   PR changes, their direct callers and the endpoints/crons behind them. The
   server reads the ready repo-intel index (no LLM, no parsing), so it is cheap
   to refetch. Also the prior PRs of the same card, which come from GitHub. Every request goes through api.ts. */
"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { BlastRadius, PrHistory } from "@devdigest/shared";

/** Query keys, generic → specific. Invalidate `all` after an index rebuild:
   a new index changes the map of every PR of the repo. */
export const blastKeys = {
  all: ["blast"] as const,
  detail: (prId: string, headSha: string) => ["blast", prId, headSha] as const,
};

/** Not under `blastKeys.all`: an index rebuild does not change the history. */
export const prHistoryKey = (prId: string, headSha: string) => ["pr-history", prId, headSha] as const;

/** Every read is a GitHub request of a few seconds, and merged PRs rarely change. */
const HISTORY_STALE_MS = 5 * 60_000;

/** Impact map of a PR. Stays idle until `ready`: GET /pulls/:id rewrites the
   PR's stored files, so reading the map before it settles could see none. */
export function useBlastRadius(prId: string | null, { headSha, ready }: { headSha: string; ready: boolean }) {
  return useQuery({
    queryKey: blastKeys.detail(prId ?? "", headSha),
    queryFn: () => api.get<BlastRadius>(`/pulls/${prId}/blast`),
    enabled: !!prId && ready,
  });
}

/** Merged pull requests that touched the same files, read from GitHub by the server. */
export function usePrHistory(prId: string | null, { headSha, ready }: { headSha: string; ready: boolean }) {
  return useQuery({
    queryKey: prHistoryKey(prId ?? "", headSha),
    queryFn: async ({ client, queryKey }) => {
      const next = await api.get<PrHistory>(`/pulls/${prId}/history`);
      // A failed read answers 200, so without this a refetch would erase a loaded list.
      const last = client.getQueryData<PrHistory>(queryKey);
      return next.unavailable === "github_error" && last && !last.unavailable ? last : next;
    },
    enabled: !!prId && ready,
    // "No token" or a failure must be asked again on the next visit.
    staleTime: (query) => (query.state.data?.unavailable ? 0 : HISTORY_STALE_MS),
  });
}
