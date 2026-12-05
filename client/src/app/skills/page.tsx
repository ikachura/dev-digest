import { SkillsLibrary } from "./_components/SkillsLibrary";

/* Route: /skills (Skills Lab → Skills). Thin route entry — the library view
   (list, editor, import) lives under _components/SkillsLibrary. State is in the
   URL: ?skill=<id|new>&tab=config|preview|versions. */
export default function SkillsPage() {
  return <SkillsLibrary />;
}
