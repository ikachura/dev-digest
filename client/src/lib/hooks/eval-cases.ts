/* hooks/eval-cases.ts — eval cases: the form, the findings that have a case, and the
   changes of a case (SPEC-11). Keys and the refresh are those of hooks/eval-runs.ts, so a
   change here refreshes all eval views. */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { EvalCase, EvalCaseDraft, EvalCaseInput, EvalCaseView, PullEvalCases } from "@devdigest/shared";
import { api, ApiError, apiFetch } from "../api";
import { evalKeys, refreshEvals, type Id } from "./eval-runs";

const ALWAYS_FRESH = { staleTime: 0, refetchOnMount: "always" } as const;

/** The same request gets the same 4xx answer again. */
const retryOnce = (failures: number, err: Error) =>
  !(err instanceof ApiError && err.status >= 400 && err.status < 500) && failures < 1;

/** A saved case with its last result. */
export function useEvalCase(caseId: Id) {
  return useQuery({
    queryKey: evalKeys.case(caseId),
    queryFn: ({ signal }) => apiFetch<EvalCaseView>(`/eval-cases/${caseId}`, { signal }),
    enabled: !!caseId,
    retry: retryOnce,
    ...ALWAYS_FRESH,
  });
}

/** What a case made from this finding would hold. Reading it stores nothing. */
export function useEvalDraft(findingId: Id) {
  return useQuery({
    queryKey: evalKeys.draft(findingId),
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
    queryKey: evalKeys.casesOfPull(prId),
    queryFn: ({ signal }) => apiFetch<PullEvalCases>(`/pulls/${prId}/eval-cases`, { signal }),
    enabled: !!prId,
    retry: retryOnce,
    select: caseByFinding,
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
    // Also after an error: a refusal or a 404 means that the shown data is old.
    onSettled: () => void refreshEvals(qc),
  });
}

/** Starts a run of one saved case with 1 trial. */
export function useRunEvalCase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (caseId: string) => api.post<{ run_id: string }>(`/eval-cases/${caseId}/run`),
    meta: OWN_ERRORS,
    // Also after an error: a refusal or a 404 means that the shown data is old.
    onSettled: () => void refreshEvals(qc),
  });
}
