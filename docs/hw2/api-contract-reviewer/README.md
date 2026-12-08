# HW2 — API Contract Reviewer walkthrough

Drafts for Part B of HW2. Everything here is created **by hand in the UI** (not seeded).

| File | Use |
|---|---|
| `system-prompt.md` | System prompt for the new agent (Agents → Add Agent) |
| `skills/breaking-change.md` | Skills → Add skill → **Create** (fields in the file's top comment) |
| `skills/response-schema.md` | **Create** |
| `skills/semver-discipline.md` | **Create** |
| `skills/deprecation-policy.md` | Skills → Add skill → **Import file** (frontmatter: name, description, type) |

## Steps
1. **Agent.** Agents → Add Agent → name `API Contract Reviewer`, description "Finds
   changes in a PR that break existing API clients: removed/renamed routes and fields,
   response schema drift, semver, deprecation.", a cheap model, system prompt = the
   whole of `system-prompt.md`.
2. **Three skills by hand** (`breaking-change`, `response-schema`, `semver-discipline`):
   Add skill → Create; copy Name / Type / Description from the comment at the top, paste
   everything below the comment as the body.
3. **One skill by import:** Add skill → Import file → `skills/deprecation-policy.md` →
   check the preview → Save skill (source: Imported).
4. **Link:** Agents → API Contract Reviewer → Skills tab → check all four.
5. **Experiment** on a PR that moves a route or renames a response field:
   - run with all four skills unchecked → note the findings;
   - run with the skills checked → note the findings;
   - open the run → Trace → Prompt assembly: the `## Skills / rules` block lists the
     enabled skills.
   - Put both results (counts by severity + the key finding) into the PR description.
