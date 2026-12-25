/* hooks/intent.ts — React Query hooks for the PR Intent layer (M3): the cached
   (or freshly derived) intent of a PR and a forced regenerate. Both routes
   answer 200 with `PrIntentResponse`; a missing model key or LLM failure comes
   back in `error`, not as an HTTP error. Every request goes through api.ts. */
"use client";

import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { PrIntentResponse } from "@devdigest/shared";

/** Query keys, generic → specific. */
export const intentKeys = {
  all: ["pull-intent"] as const,
  detail: (prId: string) => ["pull-intent", prId] as const,
  regenerate: (prId: string) => ["pull-intent", prId, "regenerate"] as const,
};

/**
 * Intent of a PR. The GET may derive it on the server (one cheap model call)
 * when nothing fresh is cached, so it can take a few seconds.
 */
export function useIntent(prId: string | null, opts?: { enabled?: boolean }) {
  return useQuery({
    queryKey: intentKeys.detail(prId ?? ""),
    queryFn: () => api.get<PrIntentResponse>(`/pulls/${prId}/intent`),
    enabled: !!prId && (opts?.enabled ?? true),
  });
}

/**
 * Force a recompute. The card shows failures inline, so the global toast is
 * skipped; the response replaces the cached intent.
 */
export function useRegenerateIntent(prId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: intentKeys.regenerate(prId),
    mutationFn: () => api.post<PrIntentResponse>(`/pulls/${prId}/intent/regenerate`),
    meta: { skipGlobalErrorToast: true },
    onSuccess: (res) => {
      qc.setQueryData<PrIntentResponse>(intentKeys.detail(prId), res);
    },
  });
}

/** True while the intent is loading, is read again or regenerates, wherever that was started. */
export function useIntentPending(prId: string): boolean {
  const { isFetching } = useIntent(prId);
  const regenerating = useIsMutating({ mutationKey: intentKeys.regenerate(prId) }) > 0;
  return isFetching || regenerating;
}
