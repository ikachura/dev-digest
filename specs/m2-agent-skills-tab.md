# Agent Skills tab (M2)

## Goal
On an agent's page (Skills Lab → Agents → agent), a **Skills** tab next to Config
lets the user choose which workspace skills the agent uses and in what order. Enabled
skills, in that order, go into the review prompt, so the tab changes what the reviewer
actually checks — not just a label.

## Scope
- In:
  - Skills tab in `AgentEditor` (`?tab=skills`): header with an "N of M enabled" counter,
    hint text, client-side filter, a list of all workspace skills with checkbox, type
    badge, and drag-to-reorder.
  - Read-only `GET /skills` (workspace skills list) — the first endpoint of a new
    `skills` server module.
  - Wiring: `run-executor` passes the agent's enabled skill bodies, in order, to
    `assemblePrompt`; the run trace records them.
  - Autosave on every toggle / reorder.
  - Skill count on `AgentCard` ("3 skills") from real links.
- Out (separate subtasks / later):
  - Creating, editing, deleting, importing skills — the **Skills** page in the left
    sidebar (Skills Lab → Skills). Separate product subtask; screenshots to come.
  - Demo skills in the seed — come with the Skills-page subtask (Decision 1).
  - Evals / Stats / CI tabs.
  - Agent version bump on skill changes (Decision 2).

## Current state (verified 2026-12-05)
- DB: `skills` (workspace-scoped: name, description, type `rubric|convention|security|custom`,
  source, body, enabled, version) and `agent_skills` (agent_id, skill_id, order; PK
  agent+skill) exist. Both tables are empty in dev; seed creates none.
- API: `GET /agents/:id/skills` → `AgentSkillLink[]` (ordered); `POST /agents/:id/skills`
  with `{ skill_ids }` replaces the whole set + order, workspace-checked
  (`assertSkillsInWorkspace` → 404 for foreign ids). No endpoint lists workspace skills.
- Prompt: `reviewer-core` `assemblePrompt` already supports `skills?: string[]`
  (`## Skills / rules` section), but `run-executor` never passes skills; the trace stores
  `prompt_assembly.skills: null`.
- Client: `AgentEditor` has only the Config tab (`TABS` in `constants.ts`,
  `VALID_TABS = ["config"]` in `agents/[id]/page.tsx`). `@devdigest/ui` has `Checkbox`,
  `Badge`, `EmptyState`, `Tabs`; no drag-and-drop library is installed (installs are
  blocked on this machine — use native HTML5 DnD).

## Design

### Behaviour (decided)
- Checkbox = the skill is linked to this agent (a row in `agent_skills`). "N of M enabled"
  = linked / all workspace skills.
- Order is stored only for linked skills (`agent_skills.order`) and is their order in the
  prompt. Enabled skills are listed first, in that order; unlinked skills below,
  alphabetically. No migration.
  - Check → the skill is appended to the end of the enabled list.
  - Uncheck → it moves to the unlinked group.
  - Dragging is allowed within the enabled group only; unlinked rows have no drag handle
    (or it is disabled).
- Autosave: every change sends the full ordered list
  `POST /agents/:id/skills { skill_ids }`. Optimistic update of the
  `["agent-skills", id]` cache; on error roll back + error toast. Rapid changes: the
  latest list wins (cancel in-flight queries, debounce ~300 ms for drag).
- Filter: client-side, case-insensitive match on name + description. While a filter is
  active, dragging is disabled (reordering a filtered subset is ambiguous); checkboxes
  still work.

### Packages touched
server · client · shared contracts (both copies) · reviewer-core (no change expected — API already there).

### Data
No schema change, no migration.

### API
- `GET /skills` → `Skill[]` (existing `Skill` contract in `knowledge.ts`), scoped by
  `workspaceId`, sorted by name. New module `server/src/modules/skills/`
  (`routes.ts` → `service.ts` → `repository.ts`), registered in `modules/index.ts`.
  The Skills-page subtask later adds CRUD to the same module.
- `GET` / `POST /agents/:id/skills` — unchanged, reused as is. Tighten: `skill_ids` must
  be unique (Zod refine → 422) so the PK can't collide.
- Onion: the agents module must not read the skills repository directly; the executor
  gets linked skills through `AgentsService` (it already owns `agent_skills`).

### Prompt wiring
- `run-executor`: before `reviewPullRequest`, load the agent's linked skills
  (`AgentsRepository.linkedSkills`, ordered) and pass
  `skills: linked.filter(s => s.skill.enabled).map(s => formatSkill(s.skill))`, where
  `formatSkill` = `### <name>\n<body>` (pure helper in `agents/helpers.ts`).
  A globally disabled skill (`skills.enabled = false`) is not sent even if linked.
- Trace: `prompt_assembly.skills` = the skills block actually sent (replaces `null`).
- Security: skill bodies are workspace-authored, treated as "trusted-ish" per
  `prompt.ts`. `INJECTION_GUARD` is not touched.

### UI (`client/src/app/agents/[id]/_components/AgentEditor/_components/SkillsTab/`)
- Folder per frontend-architecture skill: `SkillsTab.tsx`, `styles.ts`, `helpers.ts`
  (pure: split enabled/unlinked, filter, move item), `constants.ts`, `index.ts`, tests.
  Rows: `_components/SkillRow/`.
- Register: add `{ key: "skills", labelKey: "editor.tabs.skills", icon: … }` to `TABS`,
  and `"skills"` to `VALID_TABS`; `AgentEditor` renders the tab by key.
- Hooks in `client/src/lib/hooks/`:
  - `useSkills()` → `["skills"]` (new `skills.ts`)
  - `useAgentSkills(id)` → `["agent-skills", id]`
  - `useSetAgentSkills(id)`, optimistic (in `agents.ts`); on success also invalidate
    `["agents"]` so the card's count updates.
- Row: drag handle · checkbox · monospace name · type badge (rubric = blue,
  convention = green, security = red, custom = grey) · description as a tooltip on hover;
  a globally disabled skill is greyed with a hint.
- Drag: native HTML5 DnD on the row handle + keyboard alternative (focus handle,
  ↑/↓ moves, announced via `aria-live`).
- States:
  - Loading: skeleton rows.
  - Empty workspace (0 skills): `EmptyState` "No skills yet" + link to Skills Lab → Skills
    (disabled/hidden until that page exists).
  - Filter with no matches: "No skills match …".
  - Error: `ErrorState` with retry.
  - Save error: toast + rollback.
- i18n: all strings in `client/messages/en/*.json` under `agents.skills.*`.

## Acceptance criteria
- [ ] `?tab=skills` opens the Skills tab; the tab bar shows Config and Skills.
- [ ] The list shows every skill of the current workspace (none from other workspaces);
      the counter reads "N of M enabled".
- [ ] Checking/unchecking saves immediately; after reload the state is the same.
- [ ] Dragging an enabled skill changes its position; after reload the order is kept.
- [ ] A save error rolls the UI back and shows a toast.
- [ ] Filter narrows the list by name/description; drag is disabled while filtering.
- [ ] Running a review sends the enabled skills, in order, inside `## Skills / rules`;
      the run trace shows them; with no linked skills the prompt is byte-identical to today.
- [ ] Agent card shows the real linked-skill count.
- [ ] Tests:
  - server unit: `formatSkill`, executor passes skills (mock repo), `skill_ids`
    uniqueness 422.
  - server `*.it.test.ts`: `GET /skills` workspace scoping; set/reorder round-trip.
  - reviewer-core: existing prompt tests already cover the skills section.
  - client RTL: SkillsTab helpers (split/filter/move), toggle → mutation payload,
    optimistic rollback, empty/loading states, keyboard reorder.
  - e2e (optional): toggle + reload on seeded data — needs demo skills (Decision 1: later).
- [ ] Contracts identical in both `vendor/shared` copies; onion check 0 new;
      `pr-self-review` passes.

## Decisions (open questions resolved 2026-12-05)
1. **Test/demo data:** skills only in test fixtures; the seed gets demo skills together
   with the Skills-page subtask.
2. **Agent versions:** changing skills does NOT bump `agent_versions` in this feature;
   revisit together with Evals (replays need the exact skill set).
3. **Globally disabled skill** (`skills.enabled = false`): shown greyed with a hint,
   still linkable, never sent to the prompt.
4. **Description:** shown on hover (tooltip on the row), not as a second line.
5. **Skill body preview:** none in the tab; it belongs on the Skills page.

## Open questions
- None.
