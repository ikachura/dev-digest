/* hooks/agent-performance.ts — statistics of the finished agent runs of a period
   (GET /agents/performance, GET /agents/:id/stats). Opening a view always reads
   again. The query's `signal` goes to the request on purpose: without it a request
   still running when a view closes is reused when it opens again, with older data. */
"use client";

import { useQuery } from "@tanstack/react-query";
import type { AgentPerf, AgentStats } from "@devdigest/shared";
import { apiFetch } from "../api";
import { periodQuery, type PeriodChoice } from "../period";

export const agentMetricsKeys = {
  performance: (choice: PeriodChoice) => ["agent-performance", choice] as const,
  stats: (agentId: string | null | undefined, choice: PeriodChoice) => ["agent-stats", agentId, choice] as const,
};

const ALWAYS_FRESH = { staleTime: 0, refetchOnMount: "always" } as const;

export function useAgentPerformance(choice: PeriodChoice) {
  return useQuery({
    queryKey: agentMetricsKeys.performance(choice),
    queryFn: ({ signal }) => apiFetch<AgentPerf>(`/agents/performance?${periodQuery(choice)}`, { signal }),
    ...ALWAYS_FRESH,
  });
}

export function useAgentStats(agentId: string | null | undefined, choice: PeriodChoice) {
  return useQuery({
    queryKey: agentMetricsKeys.stats(agentId, choice),
    queryFn: ({ signal }) => apiFetch<AgentStats>(`/agents/${agentId}/stats?${periodQuery(choice)}`, { signal }),
    enabled: !!agentId,
    ...ALWAYS_FRESH,
  });
}
