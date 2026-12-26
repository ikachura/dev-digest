"use client";

import { useRouter } from "next/navigation";
import { useRunReview } from "@/lib/hooks/reviews";

/** Starts a multi-agent run and opens its page. After an error the user stays here. */
export function useLaunchAgents(repoId: string) {
  const router = useRouter();
  const run = useRunReview();
  return {
    launch: (prId: string, agentIds: string[]) =>
      run.mutate(
        { prId, agentIds },
        // Not called when the user has left this page meanwhile.
        { onSuccess: (res) => router.push(`/repos/${repoId}/multi-agent/${res.multi_agent_run_id}`) },
      ),
    // Also until the new page is open: a second click would pay for a second run.
    pending: run.isPending || run.isSuccess,
    error: run.error,
    /** Forget the error of the last launch, for example when another PR is chosen. */
    clearError: run.reset,
  };
}

export type AgentLaunch = ReturnType<typeof useLaunchAgents>;
