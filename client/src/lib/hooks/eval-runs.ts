/* hooks/eval-runs.ts — launches of evals and the views made from saved runs (SPEC-11).
   Opening a view always reads again, and a view with a run in progress is read every
   2 seconds. As in hooks/multi-agent.ts, the query's `signal` goes to the request on
   purpose: a request of a closed view must not answer the next one with older data. */
"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type {
  Agent,
  EvalAgentView,
  EvalComparison,
  EvalDashboard,
  EvalRunDetail,
  EvalRunRecord,
  EvalRunsStarted,
  EvalRunStatus,
} from "@devdigest/shared";
import { api, ApiError, apiFetch } from "../api";
import { periodQuery, type PeriodChoice } from "../period";

export type Id = string | null | undefined;
/** Trials per case that a launch may have. */
export type EvalTrials = 1 | 3 | 5;

/** The keys of every eval query, also of hooks/eval-cases.ts: one prefix, so that a change
    refreshes all eval views. */
export const evalKeys = {
  all: ["evals"] as const,
  dashboard: (limit: number) => ["evals", "dashboard", limit] as const,
  agent: (agentId: Id, choice: PeriodChoice | null) => ["evals", "agent", agentId, choice] as const,
  run: (runId: Id) => ["evals", "run", runId] as const,
  comparison: (a: Id, b: Id) => ["evals", "comparison", a, b] as const,
  case: (caseId: Id) => ["evals", "case", caseId] as const,
  draft: (findingId: Id) => ["evals", "draft", findingId] as const,
  casesOfPull: (prId: Id) => ["evals", "finding-cases", prId] as const,
};

/** How often a view is read again while it has a run in progress. */
const POLL_MS = 2000;

export const isNotFound = (err: unknown) => err instanceof ApiError && err.status === 404;
const isRunning = (run: EvalRunRecord | null) => run?.status === "running";

/** Always fresh, and read again while `running` says so, until the thing is gone (404). */
function liveOptions<T>(running: (data: T) => boolean) {
  return {
    staleTime: 0,
    refetchOnMount: "always",
    retry: (failures: number, err: Error) => !isNotFound(err) && failures < 1,
    // The last data survives a failed read, so a deleted run may still say "running".
    refetchInterval: ({ state }: { state: { data: T | undefined; error: Error | null } }) =>
      !isNotFound(state.error) && state.data !== undefined && running(state.data) ? POLL_MS : false,
  } as const;
}

/** All agents and the newest `limit` runs. A larger limit keeps the old rows until it is loaded. */
export function useEvalDashboard(limit: number) {
  return useQuery({
    queryKey: evalKeys.dashboard(limit),
    queryFn: ({ signal }) => apiFetch<EvalDashboard>(`/eval/dashboard?limit=${limit}`, { signal }),
    placeholderData: keepPreviousData,
    ...liveOptions<EvalDashboard>((d) => d.runs.some(isRunning) || d.agents.some((a) => isRunning(a.newest))),
  });
}

/** Cases and full runs of one agent; `choice` null = all runs. */
export function useAgentEvals(agentId: Id, choice: PeriodChoice | null) {
  return useQuery({
    queryKey: evalKeys.agent(agentId, choice),
    queryFn: ({ signal }) =>
      apiFetch<EvalAgentView>(`/agents/${agentId}/evals${choice ? `?${periodQuery(choice)}` : ""}`, { signal }),
    enabled: !!agentId,
    ...liveOptions<EvalAgentView>((view) => isRunning(view.running) || view.runs.some(isRunning)),
  });
}

const evalRunQuery = (runId: Id) => ({
  queryKey: evalKeys.run(runId),
  queryFn: ({ signal }: { signal: AbortSignal }) => apiFetch<EvalRunDetail>(`/eval-runs/${runId}`, { signal }),
  enabled: !!runId,
});

/**
 * One run with its snapshot. `shownStatus` = the status in a list that is itself read
 * every 2 seconds: then this large answer is not read again until the list says that the
 * run has ended.
 */
export function useEvalRun(runId: Id, shownStatus?: EvalRunStatus) {
  return useQuery({
    ...evalRunQuery(runId),
    ...liveOptions<EvalRunDetail>(({ run }) => isRunning(run) && shownStatus !== "running"),
  });
}

/** A run that was just started: read every 2 seconds until it ends or is gone (404), also
    while the first read has not succeeded yet. */
export function useStartedEvalRun(runId: Id) {
  return useQuery({
    ...evalRunQuery(runId),
    ...liveOptions<EvalRunDetail>(({ run }) => isRunning(run)),
    refetchInterval: ({ state }) =>
      !isNotFound(state.error) && (!state.data || isRunning(state.data.run)) ? POLL_MS : false,
  });
}

/** Two ended runs of one agent; the API puts the older one on the left. */
export function useEvalComparison(a: Id, b: Id) {
  return useQuery({
    queryKey: evalKeys.comparison(a, b),
    queryFn: ({ signal }) =>
      apiFetch<EvalComparison>(`/eval-runs/compare?${new URLSearchParams({ a: a!, b: b! })}`, { signal }),
    enabled: !!a && !!b,
    ...liveOptions<EvalComparison>(() => false),
  });
}

/** Cancel first: a FIRST load still on its way would be kept, with an answer older than the change. */
export async function refreshEvals(qc: QueryClient) {
  await qc.cancelQueries({ queryKey: evalKeys.all });
  await qc.invalidateQueries({ queryKey: evalKeys.all });
}

/** Starts a full run. The caller shows the refusal (`refusalOf` in components/eval-runs). */
export function useStartEvalRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ agentId, trials }: { agentId: string; trials: EvalTrials }) =>
      api.post<{ run_id: string }>(`/agents/${agentId}/eval-runs`, { trials }),
    meta: { skipGlobalErrorToast: true },
    // Also after a refusal: it can mean that the shown data is old.
    onSettled: () => refreshEvals(qc),
  });
}

/** Starts a full run of every enabled agent that has cases; the answer names the skipped ones. */
export function useStartAllEvalRuns() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ trials }: { trials: EvalTrials }) => api.post<EvalRunsStarted>("/eval/runs", { trials }),
    meta: { skipGlobalErrorToast: true },
    onSettled: () => refreshEvals(qc),
  });
}

export function useCancelEvalRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (runId: string) => api.post<{ ok: boolean }>(`/eval-runs/${runId}/cancel`),
    onSettled: () => refreshEvals(qc),
  });
}

/** Saves provider, model, strategy and system prompt of a run as a new version of its agent. */
export function useMakeCurrent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (runId: string) => api.post<Agent>(`/eval-runs/${runId}/make-current`),
    // The confirmation shows the error itself.
    meta: { skipGlobalErrorToast: true },
    // Nothing is awaited: the caller's own `onSuccess` would wait for these reads, and be
    // dropped when they remove its button.
    onSuccess: (agent) => {
      // The editor starts its form with what is cached, so the old prompt must not stay there.
      qc.setQueryData(["agent", agent.id], agent);
      void qc.invalidateQueries({ queryKey: ["agents"] });
      void refreshEvals(qc);
    },
  });
}
