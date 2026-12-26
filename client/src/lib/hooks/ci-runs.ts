/* hooks/ci-runs.ts — CI runs and installations (GET /ci-runs, SPEC-09). The server
   reads GitHub before it answers, so an open view asks again every 60 seconds (not
   in a hidden tab), and Refresh asks it to read at once. */
"use client";

import React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CiRunsView } from "@devdigest/shared";
import { api, apiFetch } from "../api";

export const CI_RUNS_PAGE = 50;
const REFETCH_MS = 60_000;

export const ciRunsKeys = {
  all: ["ci-runs"] as const,
  view: (agentId: string | null, limit: number) => ["ci-runs", agentId, limit] as const,
};

function viewPath(agentId: string | null, limit: number, refresh = false): string {
  const params = new URLSearchParams();
  if (agentId) params.set("agent_id", agentId);
  params.set("limit", String(limit));
  if (refresh) params.set("refresh", "true");
  return `/ci-runs?${params}`;
}

/** `agentId` null = the whole workspace. */
export function useCiRuns(agentId: string | null, limit: number) {
  const query = useQuery({
    queryKey: ciRunsKeys.view(agentId, limit),
    queryFn: ({ signal }) => apiFetch<CiRunsView>(viewPath(agentId, limit), { signal }),
    staleTime: 0,
    refetchOnMount: "always",
    refetchInterval: REFETCH_MS,
  });
  // A larger limit is a new query: keep the loaded rows while it loads, and also when it fails.
  const [kept, setKept] = React.useState<{ agentId: string | null; data: CiRunsView }>();
  if (query.data && query.data !== kept?.data) setKept({ agentId, data: query.data });
  const data = query.data ?? (kept?.agentId === agentId ? kept.data : undefined);

  return {
    data,
    isError: query.isError,
    isLoadingMore: !query.data && !!data && !query.isError,
    refetch: query.refetch,
  };
}

export function useRefreshCiRuns() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ agentId, limit }: { agentId: string | null; limit: number }) =>
      api.get<CiRunsView>(viewPath(agentId, limit, true)),
    // A request that is still running may answer later with older data.
    onMutate: ({ agentId, limit }) => qc.cancelQueries({ queryKey: ciRunsKeys.view(agentId, limit) }),
    onSuccess: (data, { agentId, limit }) => qc.setQueryData(ciRunsKeys.view(agentId, limit), data),
  });
}
