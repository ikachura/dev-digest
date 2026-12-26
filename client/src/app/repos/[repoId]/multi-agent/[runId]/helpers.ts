import type { AgentColumn, MultiAgentRun } from "@devdigest/shared";
import { ApiError } from "@/lib/api";

/** Configure page with the PR and the agents of this run that still exist (AC-16). */
export function configureHref(run: MultiAgentRun): string {
  const agents = run.columns.flatMap((c) => c.agent_id ?? []);
  return `/repos/${run.repo_id}/multi-agent/configure?pr=${run.pr_id}&agents=${agents.join(",")}`;
}

/** No such run; 422 is the answer to an address whose run id is not an id at all. */
export function isMissingRun(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.status === 422);
}

export const runningCount = (columns: AgentColumn[]) => columns.filter((c) => c.status === "running").length;
