"use client";

import React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { refreshPullsLists } from "./core";
import { intentKeys } from "./intent";
import { smartDiffKeys } from "./smart-diff";

/**
 * When an agent of the PR ends, the cached data made from its runs is old: reviews, run
 * history, Smart Diff finding lines, the intent (prepared with a run) and the PR lists.
 * Call it on the page, not in a tab: agents end whatever tab is open.
 */
export function useRefreshOnAgentEnd(prId: string | null | undefined, runningCount: number) {
  const qc = useQueryClient();
  const before = React.useRef({ prId, runningCount });

  React.useEffect(() => {
    const ended = prId === before.current.prId && runningCount < before.current.runningCount;
    before.current = { prId, runningCount };
    if (!ended || !prId) return;
    for (const queryKey of [
      ["reviews", prId],
      ["pr-runs", prId],
      ["pr-active-runs", prId],
      smartDiffKeys.detail(prId),
      intentKeys.detail(prId),
    ]) {
      void qc.invalidateQueries({ queryKey });
    }
    void refreshPullsLists(qc);
  }, [prId, runningCount, qc]);
}
