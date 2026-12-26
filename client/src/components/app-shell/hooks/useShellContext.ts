"use client";

import React from "react";
import { usePathname, useRouter } from "next/navigation";
import { type ShellContext } from "@devdigest/ui";
import { useTheme } from "../../../lib/theme";
import { useActiveRepo } from "../../../lib/repo-context";
import { usePulls } from "../../../lib/hooks";
import { GuardedLink, useGuard, useGuardedRouter } from "../../../lib/navigation-guard";
import { activeKeyFor, toShellRepo } from "../helpers";

interface ShellContextOptions {
  onOpenCommandPalette: () => void;
  /** Asks before removing a repo (the AppShell's ConfirmDialog). */
  onRemoveRepo: (id: string) => void;
  /** False: only show an already cached PR count, never load the list. */
  syncPulls: boolean;
}

/**
 * Assembles the `ShellContext` consumed by AppFrame: active nav key, the repo
 * list/active repo (mapped to the shell shape), theme, PR count, and the repo
 * selection / add / removal actions.
 */
export function useShellContext({ onOpenCommandPalette, onRemoveRepo, syncPulls }: ShellContextOptions): ShellContext {
  const pathname = usePathname() ?? "/";
  const router = useGuardedRouter();
  const rawRouter = useRouter();
  const guard = useGuard();
  const { theme, toggle } = useTheme();
  const { repoId, repos, activeRepo, setRepoId } = useActiveRepo();
  const { data: pulls } = usePulls(repoId, { enabled: syncPulls });

  const onSelectRepo = React.useCallback(
    // Guard the whole switch: the repo must not change if the user stays.
    (id: string) =>
      guard(() => {
        setRepoId(id);
        rawRouter.push(`/repos/${id}/pulls`);
      }),
    [setRepoId, guard, rawRouter],
  );

  const onAddRepo = React.useCallback(() => router.push("/onboarding"), [router]);


  return React.useMemo<ShellContext>(
    () => ({
      Link: GuardedLink,
      activeKey: activeKeyFor(pathname),
      repoId,
      repos: repos.map(toShellRepo),
      activeRepo: activeRepo ? toShellRepo(activeRepo) : null,
      theme,
      onToggleTheme: toggle,
      onOpenCommandPalette,
      onSelectRepo,
      onAddRepo,
      onRemoveRepo,
      // Sidebar badge = PRs that still NEED review, not the total PR count.
      // 0 → undefined so the badge hides entirely when nothing needs review.
      prCount: pulls?.filter((p) => p.status === "needs_review").length || undefined,
    }),
    [
      pathname,
      repoId,
      repos,
      activeRepo,
      theme,
      toggle,
      onOpenCommandPalette,
      onSelectRepo,
      onAddRepo,
      onRemoveRepo,
      pulls,
    ],
  );
}
