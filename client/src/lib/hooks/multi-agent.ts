/* hooks/multi-agent.ts — multi-agent runs and the estimates for the next one (SPEC-08).
   Opening a view always reads again. The query's `signal` goes to the request on
   purpose: a request of a closed view must not answer the next one with older data. */
"use client";

import { useQuery } from "@tanstack/react-query";
import type { AgentRunEstimate, LatestMultiAgentRun, MultiAgentRun } from "@devdigest/shared";
import { ApiError, apiFetch } from "../api";

type Id = string | null | undefined;
/** Whose latest multi-agent run: of a repository or of one PR. */
export type LatestScope = { repoId: Id } | { prId: Id };

export const multiAgentKeys = {
  all: ["multi-agent"] as const,
  run: (runId: Id) => ["multi-agent", "run", runId] as const,
  latest: (scope: LatestScope) => ["multi-agent", "latest", scope] as const,
  estimates: () => ["multi-agent", "estimates"] as const,
};

/** How often a run is read again while one of its agents is running. */
const POLL_MS = 2000;
const ALWAYS_FRESH = { staleTime: 0, refetchOnMount: "always" } as const;

const isNotFound = (err: unknown) => err instanceof ApiError && err.status === 404;

/** One multi-agent run. Reads again while an agent runs, until the run is gone (404). */
export function useMultiAgentRun(runId: Id) {
  return useQuery({
    queryKey: multiAgentKeys.run(runId),
    queryFn: ({ signal }) => apiFetch<MultiAgentRun>(`/multi-agent-runs/${runId}`, { signal }),
    enabled: !!runId,
    retry: (failures, err) => !isNotFound(err) && failures < 1,
    // The last data survives a failed read, so a deleted run may still say "running".
    refetchInterval: ({ state }) =>
      !isNotFound(state.error) && state.data?.columns.some((c) => c.status === "running") ? POLL_MS : false,
    ...ALWAYS_FRESH,
  });
}

/** Id of the most recently started multi-agent run; `id: null` when there is none. */
export function useLatestMultiAgentRun(scope: LatestScope) {
  const owner = "repoId" in scope ? scope.repoId : scope.prId;
  const path = "repoId" in scope ? `/repos/${owner}` : `/pulls/${owner}`;
  return useQuery({
    queryKey: multiAgentKeys.latest(scope),
    queryFn: ({ signal }) => apiFetch<LatestMultiAgentRun>(`${path}/multi-agent-runs/latest`, { signal }),
    enabled: !!owner,
    ...ALWAYS_FRESH,
  });
}

/** Average time and cost of the last runs per agent; an agent without such runs is absent. */
export function useRunEstimates() {
  return useQuery({
    queryKey: multiAgentKeys.estimates(),
    queryFn: ({ signal }) => apiFetch<AgentRunEstimate[]>("/agents/run-estimates", { signal }),
    ...ALWAYS_FRESH,
  });
}
