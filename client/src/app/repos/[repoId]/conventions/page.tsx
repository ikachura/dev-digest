import { ConventionsView } from "./_components/ConventionsView";

/* Route: /repos/:repoId/conventions (Skills Lab → Conventions). Thin route
   entry — the view (extract, review candidates, create a skill) lives under
   _components/ConventionsView. */
export default function ConventionsPage() {
  return <ConventionsView />;
}
