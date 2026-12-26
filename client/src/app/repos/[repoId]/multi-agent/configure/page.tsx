import { ConfigureRunView } from "./_components/ConfigureRunView";

/* Route: /repos/:repoId/multi-agent/configure?pr=<id>&agents=<id,id>. Thin route entry. */
export default function ConfigureRunPage() {
  return <ConfigureRunView />;
}
