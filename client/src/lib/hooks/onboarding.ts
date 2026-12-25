/* hooks/onboarding.ts — React Query hooks for the onboarding tour of a repository
   (SPEC-02): the saved tour with its state, and a (re-)generation. */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { OnboardingState } from "@devdigest/shared";
import { api } from "../api";

export const onboardingKeys = {
  state: (repoId: string) => ["onboarding", repoId] as const,
};

/** While a generation runs. */
const POLL_RUNNING_MS = 3_000;
/** Otherwise: an open page must notice a generation started in another tab. */
const POLL_IDLE_MS = 10_000;
/** After an error, which raises a toast each time. */
const POLL_ERROR_MS = 60_000;

/** The tour of a repository. Polls, so that every open tab follows a generation. */
export function useOnboarding(repoId: string) {
  return useQuery({
    queryKey: onboardingKeys.state(repoId),
    queryFn: () => api.get<OnboardingState>(`/repos/${repoId}/onboarding`),
    staleTime: 0,
    refetchOnWindowFocus: "always",
    refetchInterval: ({ state }) => {
      if (state.status === "error") return POLL_ERROR_MS;
      return state.data?.generating ? POLL_RUNNING_MS : POLL_IDLE_MS;
    },
  });
}

/**
 * Generate the tour (at most one model call); answers when it has ended. The page
 * shows the error inline, so the global toast is skipped.
 */
export function useGenerateOnboarding(repoId: string) {
  const qc = useQueryClient();
  const queryKey = onboardingKeys.state(repoId);
  return useMutation({
    mutationFn: () => api.post<OnboardingState>(`/repos/${repoId}/onboarding`),
    meta: { skipGlobalErrorToast: true },
    onSuccess: async (state) => {
      await qc.cancelQueries({ queryKey }); // a read that started earlier is older
      qc.setQueryData<OnboardingState>(queryKey, state);
    },
    // The connection can break while the generation goes on: ask how it stands.
    onError: () => void qc.invalidateQueries({ queryKey }),
  });
}
