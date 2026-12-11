/* hooks/smart-diff.ts — React Query hook for the Smart Diff (HW03): the PR's
   changed files grouped by role (core → tests → wiring → docs → boilerplate)
   with the lines of active findings per file. Deterministic on the server
   (no LLM call), so it is cheap to refetch. Every request goes through api.ts. */
"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { SmartDiffResponse } from "@devdigest/shared";

/** Query keys, generic → specific. Invalidate `detail(prId)` whenever the PR's
   reviews or findings change (run done, accept/dismiss, run/review deleted). */
export const smartDiffKeys = {
  all: ["smart-diff"] as const,
  detail: (prId: string) => ["smart-diff", prId] as const,
};

/** Role-grouped files of a PR; disabled until the PR id is known. */
export function useSmartDiff(prId: string | null) {
  return useQuery({
    queryKey: smartDiffKeys.detail(prId ?? ""),
    queryFn: () => api.get<SmartDiffResponse>(`/pulls/${prId}/smart-diff`),
    enabled: !!prId,
  });
}
