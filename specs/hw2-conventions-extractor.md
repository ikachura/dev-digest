# Conventions Extractor + API Contract Reviewer (HW2)

## Goal
A **Conventions** page per repo. The user runs one analysis, gets candidate house rules,
each backed by evidence from real code (file, lines, snippet). The user accepts, rejects
or edits each candidate, then builds one or more `convention` skills out of the accepted
ones. The skill goes through the existing Skills mechanism (L02) into an agent and into the
review prompt. Part B: an **API Contract Reviewer** agent built from 4 skills, plus a
"without skills vs with skills" experiment.

## Scope
- In:
  - Server module `conventions`: extract (1 LLM call), list, edit/accept/reject,
    create a skill from the selected accepted candidates.
  - Code selects the input files (`repoIntel.getConventionSamples`) and checks the
    evidence: candidates without a real file + snippet are dropped before the DB.
  - Client page `/repos/:repoId/conventions` + a sidebar entry + a "Create skill" modal.
  - Part B drafts in `docs/hw2/api-contract-reviewer/`: system prompt + 4 skills
    (`breaking-change`, `response-schema`, `semver-discipline`, `deprecation-policy`;
    the last one is for import).
- Out:
  - Stretch tasks (import from URL, Claude Code plugin, a work repo, better sampling).
  - An e2e flow: the seeded repo has no clone, so extraction cannot run there.
  - Seeding the API Contract Reviewer: the user creates it in the UI (demo).

## Decisions (agreed 2026-12-08)
1. Rejected state is stored: new `status` column (`pending | accepted | rejected`).
   `accepted` stays and is kept in sync (`accepted = status === 'accepted'`).
2. Re-scan starts over: it replaces ALL candidates (pending, accepted, rejected) with the
   new run's, all pending — model output differs run to run, so old decisions are not
   carried over. Skills already built from accepted ones stay. (Changed 2026-12-08 at the
   user's request; first version kept accepted + rejected across re-scans.)
3. The modal lists accepted candidates with checkboxes (all on). One skill per save;
   saving again with another subset/name gives several skills (P3).
4. Part B: I draft the prompt + skills and help with the experiment PR; the agent is
   created through the UI.

## Design

### Data (one generated migration, `pnpm db:generate`)
`conventions` gets:
- `status text NOT NULL DEFAULT 'pending'` (enum pending/accepted/rejected)
- `evidence_start_line integer`, `evidence_end_line integer` (computed by code, not the model)
- `created_at timestamptz DEFAULT now()` (for "last scan …")

No new table. Applying the migration to the dev DB (`pnpm db:migrate`) needs the user's OK.

### Contracts (`@devdigest/shared` knowledge.ts, server + client copy)
- `ConventionStatus = z.enum(['pending','accepted','rejected'])`
- `ConventionCandidate` + `status`, `evidence_start_line`/`evidence_end_line` (nullish),
  `created_at` (nullish). Existing fields unchanged.
- `ConventionList = { items: ConventionCandidate[], last_scan_at: string | null }`
- `ExtractConventionsResult = { items, sampled_files: string[], dropped: number }`
- `UpdateConventionBody = { rule?: string(1..500), status?: ConventionStatus }`, at least one.
- `CreateConventionSkillBody = { name, description, body, convention_ids: uuid[] (min 1) }`
- Server-only LLM schema `ConventionExtraction = { candidates: [{ rule, evidence_path,
  evidence_snippet, confidence }] }` (max 15), schemaName `'ConventionExtraction'`.

### API (`server/src/modules/conventions/`, routes → service → repository)
| Route | Does |
|---|---|
| `GET /repos/:id/conventions` | list (accepted first, then pending, rejected; by confidence) + `last_scan_at` |
| `POST /repos/:id/conventions/extract` | run analysis; tight rate limit (5/min) |
| `PATCH /repos/:id/conventions/:conventionId` | edit `rule` and/or `status` |
| `POST /repos/:id/conventions/skill` | create a skill from accepted ids |

All scoped by `workspaceId`. Errors: repo not found → 404; no clone → 409
`repo_not_cloned`; repo-intel has no ranked files → 409 `repo_not_indexed`; LLM failure
→ 502 with a readable message; skill name taken → 409 `skill_name_taken` (existing code);
an id that is not an accepted convention of this repo → 422.

### Extraction pipeline (service)
1. Repo + clone path. Files chosen by code, no model:
   - configs from the clone root if present: `tsconfig.json`, `eslint.config.*`,
     `.eslintrc*`, `.prettierrc*`, `prettier.config.*`, `biome.json`, `.editorconfig`;
   - top 12 files from `repoIntel.getConventionSamples(repoId, 12)`.
   Read through `readContainedFile` (path containment); each file capped (~8 KB / 250 lines).
2. One `completeStructured` call. Model = workspace's `conventions` feature model
   (Settings → Feature Models). The prompt treats file contents as untrusted data
   and asks for verbatim snippets (2–10 lines) and confidence 0..1.
3. Evidence check in code (pure domain function, unit-tested): the file must exist in
   the clone, and the snippet must be found in it (whitespace-normalized, line by line).
   This also gives start/end lines. No match → dropped (counted in `dropped`).
4. Dedupe by normalized rule within the batch.
   Delete all of the repo's rows, insert the new ones as pending, in one transaction.

### Skill from conventions
`POST …/skill` checks that every id is an accepted convention of the repo, then calls
`SkillsService.create` with `type: 'convention'`, `source: 'extracted'` (new internal
path; the public `CreateSkillBody.source` stays `manual | imported_url`), and
`evidence_files` = the distinct evidence paths. Link to an agent and run a review via the
existing Skills tab; the trace shows it in the Skills block (already built in L02).

### UI (`client/src/app/repos/[repoId]/conventions/`)
- Sidebar: "Conventions" under SKILLS LAB (`/repos/:repoId/conventions`).
- Header: "Conventions in `<repo>`", "N candidates · last scan X ago", Re-scan.
- States: empty (title, body, "Run extraction"); scanning (button spinner "Scanning…");
  error banner with the server message; load error.
- Toolbar: "N of M accepted", **Create skill** (disabled when 0 accepted).
- Card: rule (pencil → inline textarea, Save/Cancel), evidence header
  `path:start-end` as a link to GitHub (`https://github.com/<full_name>/blob/<branch>/<path>#Lx-Ly`),
  copy button, snippet in a code block, confidence bar (≥0.8 green, ≥0.6 amber, else red),
  Accept / Reject (clicking the active one returns it to pending). Left border colour shows status.
- Modal "Create skill": name (default `repo-conventions`), description, checkbox list of
  accepted conventions, Markdown body generated from the checked ones (editable; once
  edited by hand it is not regenerated, with a "Regenerate from selection" link),
  Cancel / Create skill, inline 409 error. Success → toast with a link to Skills.
- Strings in `client/messages/en/conventions.json` (existing keys reused, new ones added).

### Part B: API Contract Reviewer
`docs/hw2/api-contract-reviewer/`: `system-prompt.md`, `skills/breaking-change.md`,
`response-schema.md`, `semver-discipline.md`, `deprecation-policy.md` (import). Each skill:
a directive description + "good / bad" example. Experiment: same PR reviewed without and
with skills; the result goes into the PR description.

## Acceptance criteria
- [ ] P1: running the analysis shows the found conventions on the page.
- [ ] P1: each convention can be accepted or rejected (persisted across reload).
- [ ] P1: a skill is created from accepted ones; rejected ones are not in its body.
- [ ] P1: the skill can be linked to an agent and a review run with it.
- [ ] P2: evidence = file + lines + snippet, links to GitHub; unfounded ones are dropped by code.
- [ ] P2: files picked by `getConventionSamples`; exactly one LLM call per run.
- [ ] P2: rule and skill text are editable before saving; skill saved as `convention` / `extracted`.
- [ ] P3: several skills possible; Re-scan starts over (all pending), no duplicates; empty + error states; i18n.
- [ ] Tests: server unit (snippet locator, input builder, dedupe), server integration
  `conventions.it.test.ts` with `MockLLMProvider({ structuredBySchema })`
  (extract → drop unfounded → patch → skill type/source, 1 LLM call); client RTL tests for
  the card, the modal and the body builder. `typecheck` + `test` green in server and client.
- [ ] `check-onion.mjs`: 0 new violations; `check-shared-sync.sh`: in sync.

## Open questions
- Experiment PR for Part B: which repo? Option: a branch + PR in your own fork of
  `quick-blog` that renames a response field / moves a route.
