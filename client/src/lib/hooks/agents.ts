/* hooks/agents.ts — React Query hooks for the A2 Agents tab + Agent Editor. */
"use client";

import React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../api";
import { invalidateInheritedDocuments, invalidateOpenedDocuments } from "./project-context";
import type { Agent, AgentSkillLink, ModelInfo, Provider, ReviewStrategy } from "@devdigest/shared";

export function useAgents() {
  return useQuery({
    queryKey: ["agents"],
    queryFn: () => api.get<Agent[]>("/agents"),
  });
}

export function useAgent(id: string | null | undefined) {
  return useQuery({
    queryKey: ["agent", id],
    queryFn: () => api.get<Agent>(`/agents/${id}`),
    enabled: !!id,
    // A deleted agent is gone for good: don't retry its 404 (the page moves on).
    retry: (failures, err) => !(err instanceof ApiError && err.status === 404) && failures < 1,
  });
}

export interface CreateAgentInput {
  name: string;
  description?: string;
  provider: Provider;
  model: string;
  system_prompt: string;
  output_schema?: unknown;
  strategy?: ReviewStrategy;
  enabled?: boolean;
}

export function useCreateAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateAgentInput) => api.post<Agent>("/agents", input),
    // The caller shows the error inline (dialog / form) — no global toast on top.
    meta: { skipGlobalErrorToast: true },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["agents"] }),
  });
}

export interface UpdateAgentInput {
  id: string;
  patch: Partial<
    Pick<
      Agent,
      | "name"
      | "description"
      | "provider"
      | "model"
      | "system_prompt"
      | "output_schema"
      | "strategy"
      | "ci_fail_on"
      | "repo_intel"
      | "enabled"
    >
  >;
}

/**
 * `agentId` puts the saves of that agent in one scope: they reach the server one after
 * another, so the last choice is also the last one saved. `skipGlobalErrorToast` is for
 * a caller that shows the error itself.
 */
export function useUpdateAgent({
  agentId,
  skipGlobalErrorToast,
}: { agentId?: string; skipGlobalErrorToast?: boolean } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: UpdateAgentInput) => api.put<Agent>(`/agents/${id}`, patch),
    scope: agentId ? { id: `agent:${agentId}` } : undefined,
    meta: { skipGlobalErrorToast },
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ["agents"] });
      qc.setQueryData(["agent", data.id], data);
    },
  });
}

export function useDeleteAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del<{ ok: boolean }>(`/agents/${id}`),
    // The caller shows the error inline (dialog / form) — no global toast on top.
    meta: { skipGlobalErrorToast: true },
    onSuccess: (_d, id) => {
      qc.invalidateQueries({ queryKey: ["agents"] });
      qc.removeQueries({ queryKey: ["agent", id] });
      invalidateOpenedDocuments(qc); // "Used by N agents"
    },
  });
}

/** Dynamic model list for a provider (editor model picker). */
export function useProviderModels(provider: Provider | null | undefined) {
  return useQuery({
    queryKey: ["provider-models", provider],
    queryFn: () => api.get<ModelInfo[]>(`/providers/${provider}/models`),
    enabled: !!provider,
    staleTime: 5 * 60_000,
  });
}

/** Skills linked to an agent, ordered by `order` (= their order in the prompt). */
export function useAgentSkills(id: string | null | undefined) {
  return useQuery({
    queryKey: ["agent-skills", id],
    queryFn: () => api.get<AgentSkillLink[]>(`/agents/${id}/skills`),
    enabled: !!id,
  });
}

interface SetAgentSkillsContext {
  prev: AgentSkillLink[] | undefined;
  seq: number;
}

/**
 * Replace an agent's linked skills with the full ordered list `skill_ids`.
 * Optimistic: the `["agent-skills", id]` cache shows the new list at once.
 * Latest list wins: requests share a mutation scope so they reach the server in
 * order, and only the most recent call may write the server reply back or roll
 * the cache back on error (an older failure is superseded by the newer list).
 * The global error toast is skipped (`meta.skipGlobalErrorToast`); `onError`
 * runs for the latest failed save (after the rollback), even if the caller has
 * unmounted meanwhile — use it for a specific "changes reverted" toast.
 */
export function useSetAgentSkills(id: string, opts: { onError?: (err: Error) => void } = {}) {
  const qc = useQueryClient();
  const latest = React.useRef(0);
  const key = ["agent-skills", id];
  return useMutation<AgentSkillLink[], Error, string[], SetAgentSkillsContext>({
    mutationFn: (skill_ids) => api.post<AgentSkillLink[]>(`/agents/${id}/skills`, { skill_ids }),
    scope: { id: `agent-skills:${id}` },
    meta: { skipGlobalErrorToast: true },
    onMutate: async (skill_ids) => {
      const seq = ++latest.current;
      const prev = qc.getQueryData<AgentSkillLink[]>(key);
      // Write synchronously (before any await) so the list never flashes the old
      // order; cancelling afterwards is safe — a manual write becomes the state a
      // cancelled fetch reverts to, so an in-flight GET can't overwrite it.
      qc.setQueryData<AgentSkillLink[]>(
        key,
        skill_ids.map((skill_id, order) => ({ agent_id: id, skill_id, order })),
      );
      await qc.cancelQueries({ queryKey: key });
      return { prev, seq };
    },
    onError: (err, _ids, ctx) => {
      if (!ctx || ctx.seq !== latest.current) return; // superseded by a newer list
      qc.setQueryData(key, ctx.prev);
      opts.onError?.(err);
    },
    onSuccess: (data, _ids, ctx) => {
      if (ctx.seq === latest.current) qc.setQueryData(key, data);
      // skill_count on the agent list/card and the agent itself.
      qc.invalidateQueries({ queryKey: ["agents"] });
      qc.invalidateQueries({ queryKey: ["agent", id] });
      // The Context tab may have read its documents before this save reached the server.
      invalidateInheritedDocuments(qc, id);
    },
  });
}
