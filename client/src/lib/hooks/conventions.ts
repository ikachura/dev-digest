/* hooks/conventions.ts — React Query hooks for the Conventions Extractor (HW2):
   the repo's candidates, a (re-)extraction run, accept / reject / edit one
   candidate, and building a `convention` skill from accepted ones. Every request
   goes through api.ts. */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type {
  ConventionCandidate,
  ConventionList,
  CreateConventionSkillBody,
  ExtractConventionsResult,
  Skill,
  UpdateConventionBody,
} from "@devdigest/shared";
import { skillKeys } from "./skills";

/** Query keys, generic → specific. */
export const conventionKeys = {
  all: ["conventions"] as const,
  list: (repoId: string) => ["conventions", repoId] as const,
};

/** Candidates of a repo (accepted → pending → rejected) + the last scan time. */
export function useConventions(repoId: string | null | undefined) {
  return useQuery({
    queryKey: conventionKeys.list(repoId ?? ""),
    queryFn: () => api.get<ConventionList>(`/repos/${repoId}/conventions`),
    enabled: !!repoId,
  });
}

/**
 * Run the extractor (one model call). The page shows the error inline, so the
 * global toast is skipped.
 */
export function useExtractConventions(repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<ExtractConventionsResult>(`/repos/${repoId}/conventions/extract`),
    meta: { skipGlobalErrorToast: true },
    onSuccess: (res) => {
      qc.setQueryData<ConventionList>(conventionKeys.list(repoId), {
        items: res.items,
        last_scan_at: res.last_scan_at,
      });
    },
  });
}

export interface UpdateConventionInput {
  id: string;
  patch: UpdateConventionBody;
}

/** Accept / reject / edit one candidate; the list cache is patched in place. */
export function useUpdateConvention(repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: UpdateConventionInput) =>
      api.patch<ConventionCandidate>(`/repos/${repoId}/conventions/${id}`, patch),
    onSuccess: (updated) => {
      qc.setQueryData<ConventionList>(conventionKeys.list(repoId), (old) =>
        old ? { ...old, items: old.items.map((c) => (c.id === updated.id ? updated : c)) } : old,
      );
    },
  });
}

/**
 * Create a `convention` skill (source `extracted`) from accepted candidates.
 * 409 `skill_name_taken` is shown inline by the modal, so no global toast.
 */
export function useCreateConventionSkill(repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateConventionSkillBody) =>
      api.post<Skill>(`/repos/${repoId}/conventions/skill`, body),
    meta: { skipGlobalErrorToast: true },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: skillKeys.all });
      qc.invalidateQueries({ queryKey: ["agent-skills"] });
    },
  });
}
