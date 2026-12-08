# Skills library: storage, editor, import (M2 · L02 lab)

## Goal
A **Skills** page (Skills Lab → Skills in the sidebar) where the user creates, edits,
imports and toggles workspace skills. The database is the source of truth. Together with
the agent's Skills tab (`specs/m2-agent-skills-tab.md`), a skill goes all the way from
the library through an agent into the review prompt.

## Scope
- In:
  - Server CRUD module over `skills` (+ `skill_versions` snapshots).
  - Sidebar entry + `/skills` page: card list, right-side editor with **Config ·
    Preview · Versions** tabs, "Add skill" menu → **Create** / **Import file**.
  - Card: icon, name, enabled toggle, description (truncated), type badge, source
    label, footer "N agents" (count from `agent_skills`, not stored).
  - Agent card: "N skills" (already done via `Agent.skill_count`).
  - Import of a `.md` or `.zip` → preview → save only after confirmation;
    executable/other files in the archive are never run or stored.
  - `pr-self-review`: model auto-invocation off (`disable-model-invocation: true`),
    the pre-PR hook stays (only the user can unblock a PR by running /pr-self-review).
  - Lab drafts in `docs/lab-l02/`: Test Quality Reviewer system prompt + 4 skills
    (3 to create by hand, `flaky-tests.md` to import).
- Out:
  - Evals and Stats tabs, pull/accept stats on cards, "Run on evals" (later milestones).
  - Diff/Restore in Versions (list only).
  - Community catalog search (screenshot drawer) — not in the lab.
  - Seeding the Test Quality Reviewer / skills — the user creates them in the UI (lab demo).
  - Control experiment PR — decided later.

## Decisions (agreed 2026-12-05)
1. Editor tabs: Config + Preview + Versions.
2. Import formats: `.md` and `.zip` (own ZIP reader on `node:zlib`, no new deps).
3. Community search: out.
4. `pr-self-review`: `disable-model-invocation: true` + keep the PreToolUse hook.
5. Test Quality Reviewer + skills: drafts in `docs/lab-l02/`; the user creates them in the UI.

## Changes after M2 (2026-12-08, HW2)
- Versions now track the whole skill definition: a change to name, description, type
  or body bumps the version (`enabled` still doesn't). `skill_versions` gained
  `name`, `description`, `type` (nullable for old rows) and `restored_from`
  (migrations 0013, 0014). `SkillVersion` carries them.
- `POST /skills/:id/versions/:version/restore` saves an old version as a new one
  (`restored_from` set); restoring what is already live is a no-op.
- Add Skill modal: Manual · From file (.md / .zip) · Import from URL
  (`POST /skills/import/url`), and the prompt-injection check — see
  `hw2-skill-injection-check.md`. The rules below are the original M2 design.

## Design

### Data
No schema change, no migration. Existing columns: `skills` (workspace_id, name,
description, type, source, body, enabled, version, evidence_files, created_at),
`skill_versions` (skill_id, version, body, created_at).
- Create → `version = 1` + snapshot v1.
- Update that changes `body` → `version + 1` + snapshot. Name, description, type and
  `enabled` changes don't bump the version (versions track the prompt text).
- Imported file → `source = 'imported_url'` (UI label "Imported"; no new enum value,
  so no migration). Created → `'manual'`.
- Name: kebab-case slug `^[a-z0-9]+(-[a-z0-9]+)*$`, max 64 characters, unique per
  workspace (service check → 409 `skill_name_taken`).

### Contracts (`knowledge.ts`, both copies)
- `Skill` + `agent_count: number` (optional; filled by list/get).
- `SkillName` (slug regex), `SkillInput = { name, description (1..500), type, body (1..50_000) }`.
- `CreateSkillBody = SkillInput & { enabled?: boolean; source?: 'manual' | 'imported_url' }`.
- `UpdateSkillBody = Partial<SkillInput> & { enabled?: boolean }` (at least one field).
- `SkillVersion = { version, body, created_at }`.
- `SkillImportRequest = { filename, content_base64 }` — max 1 MB decoded.
- `SkillImportPreview = { name, description, type, body, source_file, ignored_files: string[], warnings: string[] }`.

### API (`server/src/modules/skills/`, all scoped by `workspaceId`)
- `GET /skills` → `Skill[]` with `agent_count` (one grouped count query).
- `GET /skills/:id` → `Skill` (404 for another workspace).
- `POST /skills` → 201 `Skill`.
- `PUT /skills/:id` → `Skill`.
- `DELETE /skills/:id` → 204; `agent_skills` rows go by cascade.
- `GET /skills/:id/versions` → `SkillVersion[]`, newest first.
- `POST /skills/import/preview` → `SkillImportPreview`. Parses only, never writes.
  Saving is a normal `POST /skills` with `source: 'imported_url'` after the user confirms.

### Import parsing (pure, `modules/skills/import.ts` + `zip.ts`)
- `.md`: optional YAML-ish frontmatter (`name`, `description`, `type`) + body.
  - Missing name → from the file name (slugified).
  - Missing description → first paragraph, with a warning.
  - Unknown type → `custom`, with a warning.
- `.zip`: read the central directory; `stored` + `deflate` entries only.
  - Limits: ≤ 200 entries, ≤ 5 MB total uncompressed, ≤ 1 MB per entry (zip-bomb
    guard); encrypted entries are rejected.
  - Pick `SKILL.md` (any depth, shortest path), else the only `.md`, else 422
    `no_skill_markdown`. Other `.md` files are ignored with a warning.
  - Everything else (scripts, binaries, `.sh`, `.js`, `.py`, …) goes into
    `ignored_files`. Never extracted to disk, never executed.
- Text is decoded as UTF-8; NUL bytes → 422.

### UI (`client/src/app/skills/`)
- Nav: add `{ key: "skills", label: "Skills", icon: "Sparkles", href: "/skills", gKey: "s" }`
  under a "SKILLS LAB" section (Agents moves there too, matching the screenshots).
- `page.tsx` thin; `?skill=<id>&tab=config|preview|versions` in the URL.
- `_components/SkillsListView` (search + cards + Add menu),
  `_components/SkillCard`, `_components/SkillEditor` (`ConfigTab`, `PreviewTab`,
  `VersionsTab`), `_components/ImportSkillModal`.
- Config form:
  - Fields: name, description (hint under the field: "This is the skill's interface —
    write it as a directive: when to apply it and what to flag."), type select, markdown
    body (monospace textarea with line numbers and a token estimate ≈ chars/4).
  - "unsaved" badge; Save / Discard; enabled toggle in the header.
  - Delete with confirm.
- Preview: `react-markdown` + `remark-gfm` (already installed), "Rendered as the
  reviewing agent receives it".
- Versions: list of vN + date, "Current" on the latest.
- Import modal: file input (`.md,.zip`) → preview (editable name, description, type;
  rendered body; list of ignored files + warnings) → "Save skill" / "Cancel".
  - Shows a trust note: "An imported skill is someone else's instructions inside your
    agent's prompt — read it before saving."
- Hooks: `useSkills`, `useSkill(id)`, `useCreateSkill`, `useUpdateSkill`,
  `useDeleteSkill`, `useSkillVersions(id)`, `useImportSkillPreview`.
  - Mutations invalidate `["skills"]`, `["skill", id]`, `["agent-skills"]`, `["agents"]`.
- States: loading skeletons, empty library (CTA to Create / Import), error + retry.
- i18n: `messages/en/skills.json`.
- The agent Skills tab's empty state gets a link to `/skills`.

## Acceptance criteria
- [ ] Skills page lists the workspace's skills with type, source, enabled toggle and "N agents".
- [ ] A skill can be created, edited, toggled and deleted in the UI; changes survive reload.
- [ ] Editing the body bumps the version and adds a row in Versions.
- [ ] Importing a `.md` and a `.zip` (with a script inside) shows a preview; nothing is
      saved before "Save skill"; the script is listed as ignored and never run.
- [ ] A skill linked to an agent and enabled appears as its own block in the run trace's
      prompt assembly; a disabled one does not.
- [ ] `pr-self-review` can't be auto-invoked by the model; `/pr-self-review` still works;
      the hook still blocks the agent's PR without a pass.
- [ ] Tests:
  - server unit: frontmatter parser, zip reader (stored/deflate, limits, bomb, no
    SKILL.md, encrypted), slug validation.
  - server it: CRUD scoping, 409 on duplicate name, version bump on body change only,
    `agent_count`, delete cascades links.
  - client RTL: card, editor dirty/save/discard, preview, versions, import modal flow
    (preview → save, cancel saves nothing).
- [ ] Contracts identical in both copies; onion 0 new; `pr-self-review` passes.
