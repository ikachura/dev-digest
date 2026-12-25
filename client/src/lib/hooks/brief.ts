/* hooks/brief.ts — React Query hooks for the PR Brief (SPEC-03): the saved brief
   of a pull request, and its (re-)generation, which only the user starts. */
"use client";

import { useEffect, useRef } from "react";
import {
  useIsMutating,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
  type MutationState,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import type { PrBriefFailure, PrBriefState } from "@devdigest/shared";
import { api, ApiError } from "../api";

export const briefKeys = {
  detail: (prId: string) => ["pull-brief", prId] as const,
  generate: (prId: string) => ["pull-brief", prId, "generate"] as const,
};

/** Why the last generation gave no brief: the server's own reason, or a failed request. */
export type BriefFailure = PrBriefFailure | "rate_limited" | "connection" | "server";

/**
 * Drop a read that is already on its way, then read again. Invalidating alone would
 * keep a FIRST load running, and its answer may be older than the change.
 */
async function readAgain(qc: QueryClient, queryKey: QueryKey) {
  await qc.cancelQueries({ queryKey, exact: true });
  await qc.invalidateQueries({ queryKey, exact: true });
}

/**
 * The saved brief of a PR; reading it never generates one. `storedHeadSha` is the
 * head commit of the PR in the PR LIST: the server compares the brief with that one,
 * so a new value means that the brief may be out of date now.
 */
export function useBrief(prId: string | null, storedHeadSha: string | null) {
  const qc = useQueryClient();
  const last = useRef({ prId, storedHeadSha });
  useEffect(() => {
    const before = last.current;
    last.current = { prId, storedHeadSha };
    if (!prId || before.prId !== prId || before.storedHeadSha === storedHeadSha) return;
    void readAgain(qc, briefKeys.detail(prId));
  }, [qc, prId, storedHeadSha]);

  return useQuery({
    queryKey: briefKeys.detail(prId ?? ""),
    queryFn: () => api.get<PrBriefState>(`/pulls/${prId}/brief`),
    enabled: !!prId,
    staleTime: 0,
  });
}

function failureOf({ status, data, error }: MutationState<PrBriefState>): BriefFailure | null {
  if (status === "success") return data?.failure ?? null;
  if (status !== "error") return null;
  if (error instanceof ApiError && error.status === 429) return "rate_limited";
  return error instanceof ApiError && error.status === 0 ? "connection" : "server";
}

/**
 * Generate the brief (at most one model call); the request answers when it has ended.
 * The state is shared through the mutation key, so it survives leaving the Overview tab.
 */
export function useGenerateBrief(prId: string) {
  const qc = useQueryClient();
  const queryKey = briefKeys.detail(prId);
  const mutationKey = briefKeys.generate(prId);
  const { mutate } = useMutation<PrBriefState, Error, void>({
    mutationKey,
    mutationFn: () => api.post<PrBriefState>(`/pulls/${prId}/brief`),
    // The reason of a failure lives here until the next generation or a page reload.
    gcTime: Infinity,
    meta: { skipGlobalErrorToast: true },
    onMutate: () => {
      // Nothing else would remove the earlier generations.
      const cache = qc.getMutationCache();
      for (const old of cache.findAll({ mutationKey, predicate: (m) => m.state.status !== "pending" })) {
        cache.remove(old);
      }
    },
    onSuccess: async (state) => {
      await qc.cancelQueries({ queryKey, exact: true }); // a read that started earlier is older
      qc.setQueryData<PrBriefState>(queryKey, state);
      // The head commit may have changed since the server made this answer.
      void qc.invalidateQueries({ queryKey, exact: true });
    },
    // The connection can break while the generation goes on: ask how it stands.
    onError: () => void readAgain(qc, queryKey),
  });
  const isGenerating = useIsMutating({ mutationKey }) > 0;
  const failures = useMutationState({
    filters: { mutationKey },
    select: (m) => failureOf(m.state as MutationState<PrBriefState>),
  });
  return {
    generate: () => {
      // A second click can come before the button is drawn as disabled.
      if (qc.isMutating({ mutationKey }) === 0) mutate();
    },
    isGenerating,
    failure: failures.at(-1) ?? null,
  };
}
