/* RunDrawer — the shared trace drawer for one run of the history, with that run's
   findings taken from the reviews of its PR. */
"use client";

import React from "react";
import type { AgentStats } from "@devdigest/shared";
import { RunTraceDrawer } from "@/components/run-trace";
import { usePrReviews } from "@/lib/hooks/reviews";

interface RunDrawerProps {
  run: AgentStats["history"][number];
  agentName: string;
  onClose: () => void;
}

export function RunDrawer({ run, agentName, onClose }: RunDrawerProps) {
  const { data } = usePrReviews(run.pr_id);
  const own = data?.filter((review) => review.run_id === run.run_id);
  // Null = unknown (loading, failed, no PR, or cached reviews from before this run):
  // the drawer then hides the section instead of saying that there are no findings.
  const known = own && (own.length > 0 || run.findings_count === 0);
  return (
    <RunTraceDrawer
      runId={run.run_id}
      agentName={agentName}
      prNumber={run.pr_number}
      findings={known ? own.flatMap((review) => review.findings) : null}
      onClose={onClose}
    />
  );
}
