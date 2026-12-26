import { AgentPerformanceView } from "./_components/AgentPerformanceView";

/* Route: /agent-performance (Global → Agent Performance). Thin route entry; the
   period is in the address: ?period=1d|30d|custom&from=…&to=… */
export default function AgentPerformancePage() {
  return <AgentPerformanceView />;
}
