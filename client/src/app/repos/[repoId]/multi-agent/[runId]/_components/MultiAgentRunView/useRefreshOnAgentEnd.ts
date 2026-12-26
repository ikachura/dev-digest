"use client";

import React from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { MultiAgentRun } from "@devdigest/shared";
import { refreshPullsLists } from "@/lib/hooks/core";
import { intentKeys } from "@/lib/hooks/intent";
import { smartDiffKeys } from "@/lib/hooks/smart-diff";
import { runningCount } from "../../helpers";

/** When an agent ends, the cached data of the PR is old: the same set as `onRunDone` of the PR page. */
export function useRefreshOnAgentEnd(run: MultiAgentRun | undefined) {
  const qc = useQueryClient();
  const prId = run?.pr_id;
  const running = run ? runningCount(run.columns) : 0;
  const before = React.useRef(0);

  React.useEffect(() => {
    const ended = running < before.current;
    before.current = running;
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
  }, [running, prId, qc]);
}
