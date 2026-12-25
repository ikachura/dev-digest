/* hooks/project-context.ts — React Query hooks for project documents (SPEC-01):
   the documents of a repository, one document's text, the refresh of the local
   clone, and the documents attached to an agent or a skill. */
"use client";

import { useIsMutating, useMutation, useQuery, useQueryClient, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { api } from "../api";
import type {
  AttachedDocument,
  ContextDocumentContent,
  DocumentAttachments,
  ProjectContextList,
  SetDocumentsBody,
} from "@devdigest/shared";

/** What the documents are attached to. */
export interface DocumentOwner {
  kind: "agent" | "skill";
  id: string;
}

/** Query and mutation keys, generic → specific; everything is per repository. */
export const contextKeys = {
  all: ["context"] as const,
  list: (repoId: string) => ["context", repoId, "list"] as const,
  /** Every opened document of the repo. */
  documents: (repoId: string) => ["context", repoId, "document"] as const,
  document: (repoId: string, path: string) => ["context", repoId, "document", path] as const,
  /** Attachments of every agent and skill in the repo. */
  allAttachments: (repoId: string) => ["context", repoId, "attachments"] as const,
  attachments: (owner: DocumentOwner, repoId: string) =>
    ["context", repoId, "attachments", owner.kind, owner.id] as const,
  /** Last list the server confirmed; the rollback target of a failed save. */
  savedAttachments: (owner: DocumentOwner, repoId: string) =>
    ["context", repoId, "saved-attachments", owner.kind, owner.id] as const,
  refresh: (repoId: string) => ["context", repoId, "refresh"] as const,
  setDocuments: (owner: DocumentOwner, repoId: string) =>
    ["context", repoId, "set-documents", owner.kind, owner.id] as const,
};

/** Reads a key built by `contextKeys.attachments`; null for any other key. */
function parseAttachmentsKey(key: QueryKey): { owner: DocumentOwner; repoId: string } | null {
  const [, repoId, part, kind, id] = key;
  if (part !== "attachments" || typeof repoId !== "string" || typeof id !== "string") return null;
  return kind === "agent" || kind === "skill" ? { owner: { kind, id }, repoId } : null;
}

/** Resolves once no mutation with this key is pending (its callbacks have run too). */
function mutationsSettled(qc: QueryClient, mutationKey: QueryKey): Promise<void> {
  return new Promise((resolve) => {
    const unsubscribe = qc.getMutationCache().subscribe(() => {
      if (qc.isMutating({ mutationKey }) > 0) return;
      unsubscribe();
      resolve();
    });
  });
}

/**
 * Drop a request that is already on its way, then refetch. Invalidating alone
 * would keep a FIRST load running, and its answer may be older than the change.
 */
async function refetchFresh(qc: QueryClient, queryKey: QueryKey) {
  await qc.cancelQueries({ queryKey, exact: true });
  await qc.invalidateQueries({ queryKey, exact: true });
}

/** Refetch the opened documents of one repo. */
function refetchDocuments(qc: QueryClient, repoId: string) {
  for (const { queryKey } of qc.getQueryCache().findAll({ queryKey: contextKeys.documents(repoId) })) {
    void refetchFresh(qc, queryKey);
  }
}

/** Refetch attachments, but never over an optimistic list: wait for its save first. */
async function refetchAttachments(qc: QueryClient, owner: DocumentOwner, repoId: string) {
  const queryKey = contextKeys.attachments(owner, repoId);
  const mutationKey = contextKeys.setDocuments(owner, repoId);
  while (qc.isMutating({ mutationKey }) > 0) await mutationsSettled(qc, mutationKey);
  await refetchFresh(qc, queryKey);
}

/** Refetch what is attached to every opened agent and skill in one repo. */
function refetchAllAttachments(qc: QueryClient, repoId: string) {
  for (const { queryKey } of qc.getQueryCache().findAll({ queryKey: contextKeys.allAttachments(repoId) })) {
    const parsed = parseAttachmentsKey(queryKey);
    if (parsed) void refetchAttachments(qc, parsed.owner, repoId);
  }
}

/** "Used by N agents" changed: refresh the opened documents of every repo. */
export function invalidateOpenedDocuments(qc: QueryClient) {
  for (const { queryKey } of qc.getQueryCache().findAll({ queryKey: contextKeys.all })) {
    if (queryKey[2] === "document") void refetchFresh(qc, queryKey);
  }
}

/**
 * The skills of `agentId` (or, without it, a skill any agent may use) changed,
 * so in every repo: what agents inherit, their totals, and "Used by N agents".
 */
export function invalidateInheritedDocuments(qc: QueryClient, agentId?: string) {
  for (const { queryKey } of qc.getQueryCache().findAll({ queryKey: contextKeys.all })) {
    const parsed = parseAttachmentsKey(queryKey);
    if (parsed?.owner.kind !== "agent" || (agentId !== undefined && parsed.owner.id !== agentId)) continue;
    void refetchAttachments(qc, parsed.owner, parsed.repoId);
  }
  invalidateOpenedDocuments(qc);
}

const documentsUrl = (owner: DocumentOwner) => `/${owner.kind}s/${owner.id}/documents`;

/** A new repository is cloned in the background; ask again until the clone is there. */
const POLL_NO_CLONE_MS = 5_000;
/** After a failed request, so that a stopped API does not raise a toast every few seconds. */
const POLL_ERROR_MS = 60_000;

/** Documents found in the repo's local clone, and the version they come from. */
export function useProjectContext(repoId: string | null | undefined) {
  const qc = useQueryClient();
  const queryKey = contextKeys.list(repoId ?? "");
  return useQuery({
    queryKey,
    queryFn: async () => {
      const list = await api.get<ProjectContextList>(`/repos/${repoId}/context`);
      const before = qc.getQueryData<ProjectContextList>(queryKey);
      // Without a clone the server reported every attached document as missing.
      if (repoId && list.has_clone && before && !before.has_clone) refetchAllAttachments(qc, repoId);
      return list;
    },
    enabled: !!repoId,
    refetchInterval: ({ state }) => {
      if (!state.data || state.data.has_clone) return false;
      return state.status === "error" ? POLL_ERROR_MS : POLL_NO_CLONE_MS;
    },
  });
}

/** One document with its text (null when the file is too large). */
export function useContextDocument(repoId: string | null | undefined, path: string | null | undefined) {
  return useQuery({
    queryKey: contextKeys.document(repoId ?? "", path ?? ""),
    queryFn: () =>
      api.get<ContextDocumentContent>(`/repos/${repoId}/context/document?path=${encodeURIComponent(path!)}`),
    enabled: !!repoId && !!path,
  });
}

/**
 * Bring the clone to the latest commit and reload the list. The state is shared
 * through the mutation key, so every Refresh button of a repo shows the progress.
 * A failure keeps the earlier list and version; `onError` shows the message.
 */
export function useRefreshContext(repoId: string, opts: { onError?: (err: Error) => void } = {}) {
  const qc = useQueryClient();
  const mutationKey = contextKeys.refresh(repoId);
  const { mutate } = useMutation<ProjectContextList, Error, void>({
    mutationKey,
    mutationFn: () => api.post<ProjectContextList>(`/repos/${repoId}/context/refresh`),
    meta: { skipGlobalErrorToast: true },
    onError: (err) => opts.onError?.(err),
    onSuccess: (list) => {
      const key = contextKeys.list(repoId);
      qc.setQueryData(key, list);
      // After the write, so a list request started before the refresh can't undo it.
      void qc.cancelQueries({ queryKey: key });
      refetchAllAttachments(qc, repoId);
      refetchDocuments(qc, repoId);
    },
  });
  const isRefreshing = useIsMutating({ mutationKey }) > 0;
  return { refresh: () => mutate(), isRefreshing };
}

/**
 * Documents attached to an agent or a skill in this repo, in prompt order.
 * Refetched on every mount: a skill edited elsewhere changes what an agent inherits.
 */
export function useDocumentAttachments(owner: DocumentOwner, repoId: string | null | undefined) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: contextKeys.attachments(owner, repoId ?? ""),
    queryFn: () =>
      api.get<DocumentAttachments>(`${documentsUrl(owner)}?repo_id=${encodeURIComponent(repoId ?? "")}`),
    enabled: !!repoId,
    // While a save is on its way the server may still answer with the old list.
    refetchOnMount: () =>
      qc.isMutating({ mutationKey: contextKeys.setDocuments(owner, repoId ?? "") }) > 0 ? false : "always",
  });
}

/** The attachments as they will look after saving `paths`; sizes and limits come with the reply. */
function withPaths(
  prev: DocumentAttachments,
  paths: readonly string[],
  list: ProjectContextList | undefined,
): DocumentAttachments {
  const attached = new Map(prev.attached.map((d) => [d.path, d]));
  const inherited = new Map(prev.inherited.map((d) => [d.path, d]));
  const found = new Map(list?.documents.map((d) => [d.path, d]));
  return {
    ...prev,
    attached: paths.map((path): AttachedDocument => {
      const known = attached.get(path);
      if (known) return known;
      const doc = found.get(path);
      return {
        path,
        type: doc?.type ?? null,
        size: doc?.size ?? null,
        status: doc?.status ?? "ok",
        tokens: inherited.get(path)?.tokens ?? null,
        suspicious: doc?.suspicious ?? false,
      };
    }),
    inherited: prev.inherited.filter((d) => !paths.includes(d.path)),
  };
}

/**
 * Replace the attached documents with the full ordered list of paths.
 * Optimistic, and the latest list wins: saves share a scope, so they reach the
 * server in order, and only the last pending one writes its reply or rolls back.
 * The rollback target is the last list the server confirmed, not the optimistic
 * list of an earlier save, which may have failed too.
 * `onError` runs after the rollback, even if the caller has unmounted.
 */
export function useSetDocuments(
  owner: DocumentOwner,
  repoId: string,
  opts: { onError?: (err: Error) => void } = {},
) {
  const qc = useQueryClient();
  const key = contextKeys.attachments(owner, repoId);
  const savedKey = contextKeys.savedAttachments(owner, repoId);
  const mutationKey = contextKeys.setDocuments(owner, repoId);
  // A mutation still counts as pending inside its own callbacks.
  const isLastPending = () => qc.isMutating({ mutationKey }) === 1;

  return useMutation<DocumentAttachments, Error, string[]>({
    mutationKey,
    mutationFn: (paths) =>
      api.put<DocumentAttachments>(documentsUrl(owner), { repo_id: repoId, paths } satisfies SetDocumentsBody),
    scope: { id: mutationKey.join(":") },
    meta: { skipGlobalErrorToast: true },
    onMutate: async (paths) => {
      const current = qc.getQueryData<DocumentAttachments>(key);
      if (!current) return;
      if (isLastPending()) qc.setQueryData(savedKey, current);
      // Written before any await so the list never flashes the old order; a
      // cancelled fetch then reverts to this value, not to the earlier one.
      qc.setQueryData(key, withPaths(current, paths, qc.getQueryData(contextKeys.list(repoId))));
      await qc.cancelQueries({ queryKey: key });
    },
    onError: (err) => {
      if (!isLastPending()) return; // superseded by a newer list
      const saved = qc.getQueryData<DocumentAttachments>(savedKey);
      if (saved) qc.setQueryData(key, saved);
      opts.onError?.(err);
    },
    onSuccess: (data) => {
      qc.setQueryData(savedKey, data);
      if (isLastPending()) {
        qc.setQueryData(key, data);
        void qc.cancelQueries({ queryKey: key });
      }
      refetchDocuments(qc, repoId); // "Used by N agents" of the opened documents
    },
  });
}
