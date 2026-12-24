/* useIndexRebuild — "Rebuild index": enqueue a resync, wait until the index row is
   rewritten, then refresh every impact map.
   The wait is a plain async loop, not a component effect: it goes on in a hidden
   tab and after the card unmounts. Its phase lives in the QueryClient cache per
   repo, so every card of the repo shows it and only the loop acts on the result. */
"use client";

import { skipToken, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { blastKeys } from "@/lib/hooks/blast";
import {
  fetchRepoIntelState,
  repoIntelStateKey,
  useResyncRepoIntel,
  type ResyncResponse,
} from "@/lib/hooks/repo-intel";
import { REBUILD_POLL_MS, REBUILD_TIMEOUT_MS } from "../../constants";

export type RebuildPhase = "idle" | "running" | "failed" | "timeout" | "stillIncomplete";

const rebuildKey = (repoId: string) => ["index-rebuild", repoId] as const;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function useIndexRebuild(repoId: string) {
  const qc = useQueryClient();
  const resync = useResyncRepoIntel(repoId);
  // Client state in the cache: never fetched, only written by runRebuild.
  const { data: phase } = useQuery<RebuildPhase>({
    queryKey: rebuildKey(repoId),
    queryFn: skipToken,
    initialData: "idle",
    staleTime: Infinity,
  });
  return { phase, start: () => runRebuild(qc, repoId, () => resync.mutateAsync()) };
}

async function runRebuild(qc: QueryClient, repoId: string, enqueue: () => Promise<ResyncResponse>): Promise<void> {
  const key = rebuildKey(repoId);
  if (qc.getQueryData<RebuildPhase>(key) === "running") return;
  const setPhase = (phase: RebuildPhase) => qc.setQueryData<RebuildPhase>(key, phase);
  const deadline = Date.now() + REBUILD_TIMEOUT_MS;
  setPhase("running");

  let baseline: string;
  try {
    baseline = (await fetchRepoIntelState(repoId)).updatedAt;
    if ((await enqueue()).degraded) return void setPhase("failed");
  } catch {
    return void setPhase("failed");
  }

  // Only `updatedAt` signals the end: while the rebuild runs, the row turns
  // `partial` with the old timestamp. The state is read AFTER each wait, so one
  // last check always precedes the timeout, even if the timers were frozen.
  for (;;) {
    await sleep(Math.max(0, Math.min(REBUILD_POLL_MS, deadline - Date.now())));
    const expired = Date.now() >= deadline;
    const state = await fetchRepoIntelState(repoId).catch(() => null); // a missed poll is not a result
    if (state && state.updatedAt !== baseline) {
      qc.setQueryData(repoIntelStateKey(repoId), state);
      // A map still loading was read from the half-built index: drop it, or it
      // would land after the invalidation and count as fresh.
      await qc.cancelQueries({ queryKey: blastKeys.all });
      await qc.invalidateQueries({ queryKey: blastKeys.all });
      return void setPhase(state.status === "full" ? "idle" : "stillIncomplete");
    }
    if (expired) return void setPhase("timeout");
  }
}
