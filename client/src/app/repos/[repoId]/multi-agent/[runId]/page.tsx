import { MultiAgentRunView } from "./_components/MultiAgentRunView";

/* Route: /repos/:repoId/multi-agent/:runId — the results of one multi-agent run. Thin
   route entry; the view is in the address: ?view=columns|tabs&agent=<agent run id> */
export default function MultiAgentRunPage() {
  return <MultiAgentRunView />;
}
