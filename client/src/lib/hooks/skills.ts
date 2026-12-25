/* hooks/skills.ts — React Query hooks for workspace skills (Skills Lab):
   the library list, one skill, its body versions, create/update/delete and the
   import preview. Every request goes through api.ts. */
"use client";

import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { invalidateInheritedDocuments } from "./project-context";
import type {
  CreateSkillBody,
  Skill,
  SkillImportPreview,
  SkillImportRequest,
  SkillImportUrlRequest,
  SkillVersion,
  UpdateSkillBody,
} from "@devdigest/shared";

/** Query keys, generic → specific. Shared by hooks and invalidation. */
export const skillKeys = {
  all: ["skills"] as const,
  detail: (id: string) => ["skill", id] as const,
  versions: (id: string) => ["skill-versions", id] as const,
};

/** Every skill of the current workspace (with `agent_count`), sorted by name server-side. */
export function useSkills() {
  return useQuery({
    queryKey: skillKeys.all,
    queryFn: () => api.get<Skill[]>("/skills"),
  });
}

/** One skill. Shows the list's copy (if cached) while the detail loads. */
export function useSkill(id: string | null | undefined) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: skillKeys.detail(id ?? ""),
    queryFn: () => api.get<Skill>(`/skills/${id}`),
    enabled: !!id,
    placeholderData: () => qc.getQueryData<Skill[]>(skillKeys.all)?.find((s) => s.id === id),
  });
}

/** Body snapshots of a skill, newest first. */
export function useSkillVersions(id: string | null | undefined) {
  return useQuery({
    queryKey: skillKeys.versions(id ?? ""),
    queryFn: () => api.get<SkillVersion[]>(`/skills/${id}/versions`),
    enabled: !!id,
  });
}

/** Refresh everything that shows a skill: the library, agent Skills tabs, agent cards
    (skill_count), and the documents agents inherit from it. */
function invalidateSkillViews(qc: QueryClient, id?: string) {
  qc.invalidateQueries({ queryKey: skillKeys.all });
  qc.invalidateQueries({ queryKey: ["agent-skills"] });
  qc.invalidateQueries({ queryKey: ["agents"] });
  invalidateInheritedDocuments(qc);
  if (id) qc.invalidateQueries({ queryKey: skillKeys.versions(id) });
}

/**
 * Create a skill (manual or a confirmed import). Errors such as 409
 * `skill_name_taken` are shown inline by the caller, so the global toast is skipped.
 */
export function useCreateSkill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateSkillBody) => api.post<Skill>("/skills", body),
    meta: { skipGlobalErrorToast: true },
    onSuccess: (skill) => {
      qc.setQueryData(skillKeys.detail(skill.id), skill);
      invalidateSkillViews(qc, skill.id);
    },
  });
}

export interface UpdateSkillInput {
  id: string;
  patch: UpdateSkillBody;
}

/** Update a skill. A body change bumps the version server-side (new snapshot). */
export function useUpdateSkill(opts: { inlineErrors?: boolean } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: UpdateSkillInput) => api.put<Skill>(`/skills/${id}`, patch),
    // The editor shows its errors (e.g. a 409 on rename) inline; a card toggle relies on the toast.
    meta: opts.inlineErrors ? { skipGlobalErrorToast: true } : undefined,
    onSuccess: (skill) => {
      qc.setQueryData(skillKeys.detail(skill.id), skill);
      invalidateSkillViews(qc, skill.id);
    },
  });
}

/**
 * Restore an older version: the server saves its body as a new version marked
 * `restored_from` (same body as the live one → unchanged skill).
 */
export function useRestoreSkillVersion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) =>
      api.post<Skill>(`/skills/${id}/versions/${version}/restore`),
    onSuccess: (skill) => {
      qc.setQueryData(skillKeys.detail(skill.id), skill);
      invalidateSkillViews(qc, skill.id);
    },
  });
}

/** Delete a skill; its agent links go by cascade server-side. */
export function useDeleteSkill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del<void>(`/skills/${id}`),
    // The caller shows the error inline (dialog / form) — no global toast on top.
    meta: { skipGlobalErrorToast: true },
    onSuccess: (_d, id) => {
      qc.removeQueries({ queryKey: skillKeys.detail(id) });
      qc.removeQueries({ queryKey: skillKeys.versions(id) });
      invalidateSkillViews(qc);
    },
  });
}

/** Parse an uploaded .md / .zip into a preview. Never writes; errors shown inline. */
export function useImportSkillPreview() {
  return useMutation({
    mutationFn: (req: SkillImportRequest) => api.post<SkillImportPreview>("/skills/import/preview", req),
    meta: { skipGlobalErrorToast: true },
  });
}

/** Fetch one markdown file from a URL into a preview (the server fetches; never writes). */
export function useImportSkillUrl() {
  return useMutation({
    mutationFn: (req: SkillImportUrlRequest) => api.post<SkillImportPreview>("/skills/import/url", req),
    meta: { skipGlobalErrorToast: true },
  });
}
