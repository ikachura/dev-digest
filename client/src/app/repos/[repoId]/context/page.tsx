import { ProjectContextView } from "./_components/ProjectContextView";

/* Route: /repos/:repoId/context (Workspace → Project Context). Thin route
   entry — the read-only documents browser lives under
   _components/ProjectContextView. */
export default function ProjectContextPage() {
  return <ProjectContextView />;
}
