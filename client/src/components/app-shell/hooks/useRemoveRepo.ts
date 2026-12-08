"use client";

import React from "react";
import { useActiveRepo } from "../../../lib/repo-context";
import { useDeleteRepo } from "../../../lib/hooks";
import { useGuardedRouter } from "../../../lib/navigation-guard";

/**
 * Repo removal from the switcher, confirmed in the app's ConfirmDialog:
 * `request(id)` opens it, `confirm()` deletes and, when the active repo went,
 * moves to the next repo (or onboarding).
 */
export function useRemoveRepo() {
  const router = useGuardedRouter();
  const { repoId, repos } = useActiveRepo();
  const deleteRepo = useDeleteRepo();
  const [pendingId, setPendingId] = React.useState<string | null>(null);

  const request = React.useCallback(
    (id: string) => {
      deleteRepo.reset();
      setPendingId(id);
    },
    [deleteRepo],
  );
  const cancel = React.useCallback(() => setPendingId(null), []);
  const confirm = React.useCallback(() => {
    if (!pendingId) return;
    const id = pendingId;
    deleteRepo.mutate(id, {
      onSuccess: () => {
        setPendingId(null);
        if (repoId === id) {
          const next = repos.find((r) => r.id !== id);
          router.push(next ? `/repos/${next.id}/pulls` : "/onboarding");
        }
      },
    });
  }, [pendingId, deleteRepo, repoId, repos, router]);

  const target = pendingId ? repos.find((r) => r.id === pendingId) : undefined;
  return {
    pending: pendingId !== null,
    targetName: target?.full_name ?? null,
    request,
    cancel,
    confirm,
    isPending: deleteRepo.isPending,
    error: deleteRepo.error ? deleteRepo.error.message : null,
  };
}
