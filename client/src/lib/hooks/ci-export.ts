/* hooks/ci-export.ts — export of an agent to GitHub Actions (SPEC-09). */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  CiExportInputBody,
  CiExportPreview,
  CiExportResult,
  CiPostAs,
  CiSecretStatus,
  CiTrigger,
} from "@devdigest/shared";
import { api } from "../api";
import { ciRunsKeys } from "./ci-runs";

export interface CiPreviewInput {
  agentId: string;
  /** Null = no repository to ask about yet. */
  repo: string | null;
  triggers: CiTrigger[];
  postAs: CiPostAs;
}

/**
 * The files of the export. Never from the cache, and never read again behind the user's
 * back: the export sends the fingerprint of the files that were on screen.
 */
export function useCiExportPreview({ agentId, repo, triggers, postAs }: CiPreviewInput) {
  return useQuery({
    queryKey: ["ci-export", agentId, repo, triggers, postAs],
    queryFn: () => {
      const query = new URLSearchParams({ repo: repo ?? "", triggers: triggers.join(","), post_as: postAs });
      return api.get<CiExportPreview>(`/agents/${agentId}/ci-export?${query}`);
    },
    enabled: repo !== null,
    staleTime: 0,
    gcTime: 0,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });
}

/** Does the repository have the API key? The studio asks only about the name. */
export function useCiSecret(agentId: string, repo: string) {
  return useQuery({
    queryKey: ["ci-secret", agentId, repo],
    queryFn: () => api.get<CiSecretStatus>(`/agents/${agentId}/ci-secret?${new URLSearchParams({ repo })}`),
    staleTime: 0,
  });
}

export function useExportCi(agentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CiExportInputBody) => api.post<CiExportResult>(`/agents/${agentId}/export-ci`, input),
    // The wizard shows the reason itself and stays open.
    meta: { skipGlobalErrorToast: true },
    // Not awaited: this read asks GitHub and may take seconds. A first load that is still
    // running is dropped, because its answer may be older than the export.
    onSuccess: () => {
      void qc.cancelQueries({ queryKey: ciRunsKeys.all }).then(() => qc.invalidateQueries({ queryKey: ciRunsKeys.all }));
    },
  });
}
