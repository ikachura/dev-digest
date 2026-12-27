import type { EvalDashboard } from "@devdigest/shared";
import type { LaunchTarget } from "@/components/eval-runs";

/** The agents that "Run all agents" starts: enabled and with cases. The server decides in
    `launchAll` (server/src/modules/evals/runs.service.ts); this only shows the totals before. */
export const targetsOf = (data: EvalDashboard | undefined): LaunchTarget[] =>
  (data?.agents ?? [])
    .filter(({ agent, cases_total }) => agent.enabled && cases_total > 0)
    .map(({ agent, cases_total, estimate }) => ({ id: agent.id, name: agent.name, cases: cases_total, estimate }));
