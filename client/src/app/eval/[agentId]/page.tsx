import { AgentEvalView } from "./_components/AgentEvalView";

/* Route: /eval/:agentId. Thin route entry: one agent over the period in the address
   (?period=1d|30d|custom&from=…&to=…). */
export default function AgentEvalPage() {
  return <AgentEvalView />;
}
