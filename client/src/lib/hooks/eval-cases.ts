/* hooks/eval-cases.ts — eval cases: the form, the findings that have a case, and the run
   of one case (SPEC-11). Every key starts with "evals", so a change refreshes all eval
   views, also those of hooks/eval-runs.ts. */
"use client";

import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type {
  EvalCase,
  EvalCaseDraft,
  EvalCaseInput,
  EvalCaseView,
  EvalRunDetail,
  PullEvalCases,
} from "@devdigest/shared";
import { api, ApiError, apiFetch } from "../api";

type Id = string | null | undefined;

export const evalCaseKeys = {
  all: ["evals"] as const,
  case: (caseId: Id) => ["evals", "case", caseId] as const,
  draft: (findingId: Id) => ["evals", "draft", findingId] as const,
  ofPull: (prId: Id) => ["evals", "finding-cases", prId] as const,
  caseRun: (runId: Id) => ["evals", "case-run", runId] as const,
};

/** How often a case run is read again until it ends. */
const POLL_MS = 2000;
const ALWAYS_FRESH = { staleTime: 0, refetchOnMount: "always" } as const;

export const isNotFound = (err: unknown) => err instanceof ApiError && err.status === 404;
/** The same request gets the same 4xx answer again. */
const retryOnce = (failures: number, err: Error) =>
  !(err instanceof ApiError && err.status >= 400 && err.status < 500) && failures < 1;

/** A first load that is still running may answer with data from before the change. */
async function refreshEvals(qc: QueryClient) {
  await qc.cancelQueries({ queryKey: evalCaseKeys.all });
  await qc.invalidateQueries({ queryKey: evalCaseKeys.all });
}

/** A saved case with its last result. */
export function useEvalCase(caseId: Id) {
  return useQuery({
    queryKey: evalCaseKeys.case(caseId),
    queryFn: ({ signal }) => apiFetch<EvalCaseView>(`/eval-cases/${caseId}`, { signal }),
    enabled: !!caseId,
    retry: retryOnce,
    ...ALWAYS_FRESH,
  });
}

/** What a case made from this finding would hold. Reading it stores nothing. */
export function useEvalDraft(findingId: Id) {
  return useQuery({
    queryKey: evalCaseKeys.draft(findingId),
    queryFn: ({ signal }) => apiFetch<EvalCaseDraft>(`/findings/${findingId}/eval-draft`, { signal }),
    enabled: !!findingId,
    retry: retryOnce,
    ...ALWAYS_FRESH,
  });
}

const caseByFinding = (rows: PullEvalCases) => new Map(rows.map((r) => [r.finding_id, r.case_id]));

/** Finding id → case id, for the findings of a PR that have a case. */
export function useFindingCases(prId: Id) {
  return useQuery({
    queryKey: evalCaseKeys.ofPull(prId),
    queryFn: ({ signal }) => apiFetch<PullEvalCases>(`/pulls/${prId}/eval-cases`, { signal }),
    enabled: !!prId,
    retry: retryOnce,
    select: caseByFinding,
    ...ALWAYS_FRESH,
  });
}

/** The run of one case; read again until it ends or is gone (404). */
export function useEvalCaseRun(runId: Id) {
  return useQuery({
    queryKey: evalCaseKeys.caseRun(runId),
    queryFn: ({ signal }) => apiFetch<EvalRunDetail>(`/eval-runs/${runId}`, { signal }),
    enabled: !!runId,
    retry: retryOnce,
    refetchInterval: ({ state }) =>
      !isNotFound(state.error) && (state.data?.run.status ?? "running") === "running" ? POLL_MS : false,
    ...ALWAYS_FRESH,
  });
}

export interface SaveEvalCaseInput {
  /** Null = a new case of `agentId`. */
  caseId: string | null;
  agentId: string;
  input: EvalCaseInput;
}

/** The caller shows the errors of these mutations itself. */
const OWN_ERRORS = { skipGlobalErrorToast: true };

export function useSaveEvalCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ caseId, agentId, input }: SaveEvalCaseInput) =>
      caseId
        ? api.put<EvalCase>(`/eval-cases/${caseId}`, input)
        : api.post<EvalCase>(`/agents/${agentId}/eval-cases`, input),
    meta: OWN_ERRORS,
    onSuccess: () => void refreshEvals(qc),
  });
}

export function useDeleteEvalCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (caseId: string) => api.del<EvalCase>(`/eval-cases/${caseId}`),
    meta: OWN_ERRORS,
    onSuccess: () => void refreshEvals(qc),
  });
}

/** Starts a run of one saved case with 1 trial. */
export function useRunEvalCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (caseId: string) => api.post<{ run_id: string }>(`/eval-cases/${caseId}/run`),
    meta: OWN_ERRORS,
    onSuccess: () => void refreshEvals(qc),
  });
}
