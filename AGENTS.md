# DevDigest — local-first AI PR review

Import a PR, run reviewer agents on it, get grounded structured findings.
Starter template: roadmap milestones M1–M8 add features back (see README.md).

## Agent tooling (Claude Code, Codex, others)
- This `AGENTS.md` (root + one per package) is the canonical rule set. Each `CLAUDE.md`
  next to it only imports it (`@AGENTS.md`) — edit `AGENTS.md`, never `CLAUDE.md`.
- If `AGENTS.local.md` exists, read it FIRST: git-ignored, machine-specific notes
  (PATH, which install commands must not run, how to start the stack here).
- Start agents from the repo root. Started inside a package, Claude Code treats root
  files as external imports and may skip `AGENTS.md` / `AGENTS.local.md` (headless
  `claude -p` always does); Codex only loads AGENTS.md files from root down to its cwd.
- Subagents: `.agents/agents/<name>.md` (canonical; overview in its `README.md`); `.claude/agents` is a symlink to it
  for Claude Code. Model/effort sit in each frontmatter: Opus for `implementation-planner`,
  `spec-creator` (high), `brainstorm`, `implementer-*` (medium);
  Sonnet for `architecture-reviewer` (high), `researcher`, `plan-verifier` (medium), `test-writer-*`, `doc-writer` (low). The plan gives each unit a
  `model:` — pass it as the Agent `model` override (Sonnet for mechanical units).
  - `researcher` — read-only (repo + web), structured sourced report; use it for research
    instead of reading widely yourself.
  - `brainstorm` — read-only; before planning, generates 3–5 genuinely different options,
    scores them on weighted criteria and recommends one (Best-of-N) for `implementation-planner`.
  - `spec-creator` — writes one `SPEC-NN` spec with EARS criteria, only in the target module's
    `specs/` (`.agents/hooks/spec-write-guard.sh`). Give it the request, the module and design
    files. It first returns questions: ask the user ALL of them (AskUserQuestion), never answer
    for the user, and send the answers to the same agent (SendMessage) until it writes the spec.
    Set `Status: approved` only after the user's explicit yes.
  - `implementation-planner` — read-only; plans **how** to build an approved spec, never writes or
    changes requirements. It first returns questions about the spec, with recommendations, and the
    execution mode: ask the user ALL of them (AskUserQuestion), never answer for the user, and send
    the answers to the same agent (SendMessage) until it returns the plan. An answer that changes
    the spec goes to `spec-creator` and the user's approval first. Save the plan next to the spec as
    `SPEC-NN-<slug>.plan.md` before implementing. A small change may be planned without a spec, only
    after the user's explicit yes → `<slug>.plan.md` in the same folder.
    - `Mode: multi-agent` — units with disjoint file ownership, run by subagents in parallel waves.
    - `Mode: single-thread` — the main session does every unit itself, in order, without
      implementer, test-writer or doc-writer subagents; "After the code" below still applies.
  - `implementer-backend` (server/, reviewer-core/, mcp/, contracts; preloads onion, fastify,
    drizzle) and `implementer-frontend` (client/; preloads frontend-architecture, react,
    next, RTL) — one work unit per instance, edit only owned files, verify with
    typecheck/tests, never commit. Run a wave's units in parallel in this checkout
    (no worktrees: they lack the local `node_modules`).
  - `test-writer-backend` / `test-writer-frontend` — test files only, prove each new test
    can fail, report defects instead of fixing production code; planned in a later wave.
  - `architecture-reviewer` (rule-ID findings with evidence) and `plan-verifier`
    (traceability matrix over every plan item) — never edit; their Bash is limited to
    read-only checks by `.agents/hooks/readonly-bash.sh` (frontmatter `PreToolUse` hook).
  - `doc-writer` — Markdown docs only, via its doc map, with Mermaid diagrams; runs last.
  - Flow: (`researcher` / `brainstorm` →) `spec-creator` ⇄ user → user approves →
    `implementation-planner` ⇄ user (spec check, execution mode) → save the plan →
    cross-model review of the plan → user approves →
    `run-plan` skill: implementers
    wave by wave, or the main session unit by unit → "After the code" → user runs `/pr-self-review`.
    Afterwards the user may run `/workflow-retro` (manual-only skill): cost, agents and lessons of the session.
  - Cross-model review of the plan (a plan with a spec; ask the user before skipping it): a model of another
    family than the plan's author reads the plan, the spec and the code, read-only, and reports what would
    fail, with evidence. Follow the `cross-model-review` skill; Codex CLI is the default; the user's consent
    to send the plan there is asked for or recorded in `AGENTS.local.md`. `implementation-planner` checks each finding in the code, accepts or rejects
    it with a reason and updates the plan; its table goes into the plan as "Cross-model review". Then the
    user approves the plan together with that table.
  - After the code (both modes), in this order:
    1. Reviews in parallel: `architecture-reviewer` (written rules only, it does not look for bugs) and
       a bug review of the same diff, untracked files included: the `/code-review` skill in Claude Code, elsewhere a fresh agent
       asked only for correctness bugs. In `single-thread` always a fresh agent: the session wrote the code itself. Fix blockers and confirmed bugs.
       Run `architecture-reviewer` with the Agent `model` override `opus` when the diff has a new server
       module, new or changed DB queries, security-sensitive code or `reviewer-core/src/prompt.ts`.
    2. `test-writer-*` units, if the plan has any. Send the defects they find to an implementer.
    3. Live check by the main session: every `live check` in the plan's Coverage, in the browser or
       against the running API. Write down the steps, what was seen, and the tree it ran on.
    4. `plan-verifier`, with the check results, the live check results and the reviewer report. On
       `NEEDS LIVE CHECK`, do the listed checks and send it the results.
    5. Docs (`doc-writer`, or the main session in `single-thread`), only after its `PASS`.
  - Fix loop: the implementer of that package (the main session in `single-thread`) fixes; then rerun
    typecheck and the affected tests, and have the agent that raised the point check it again. A fix
    made after step 1 that changes production code also gets step 1 again, for the changed files, and
    the live checks it affects. A small fix after step 4 (one place, no new import, query, route or
    contract) needs only its tests, a bug review of the changed lines and the affected items of
    `plan-verifier`. After two failed rounds on the same point, stop and ask the user.
  - The code may differ from an `AC-n` or a Non-goal only after the spec is changed by `spec-creator`
    and approved again by the user; a reason written in the plan is not enough.
  - Token budget: research the repo once. Run one `researcher` (repo + web together);
    add `brainstorm` only when several approaches are genuinely open. Hand their reports
    to `implementation-planner`, which reuses them instead of exploring again. Give `plan-verifier` the
    check results already run on the current tree (and the architecture-reviewer report)
    so it cites them instead of re-running whole suites.
  - Test an agent or skill on the models it will really run on. In `claude -p` the aliases `opus` and
    `sonnet` follow the installed CLI and may mean an older version than in the app. Pin both to the
    app's versions, then check `modelUsage` in the `--output-format json` result:
    `ANTHROPIC_DEFAULT_OPUS_MODEL=claude-opus-5-6 ANTHROPIC_DEFAULT_SONNET_MODEL=claude-sonnet-5-6 claude -p …`
- Before editing inside a package, read that package's `AGENTS.md` (listed in Map).
  Not every agent loads nested files on its own.
- Skills: `.agents/skills/<name>/SKILL.md` (canonical); `.claude/skills` is a symlink
  to it for Claude Code. When a rule here names a skill, open its `SKILL.md` and follow it.

## Stack
Node 22+ · TypeScript 5 (ESM) · Fastify 5 · Drizzle ORM + postgres-js ·
Postgres 16 + pgvector (Docker) · Next.js 15 / React 19 · TanStack Query ·
Zod 3 · Vitest 2. pnpm for `server/`, `client/` + `evals/`, npm for `reviewer-core/`, `agent-runner/`,
`mcp/` + `e2e/`.

## Commands
- Whole stack: `./scripts/dev.sh` (`--no-seed` · `--no-client` · `--db-only`)
  → web :3000, API :3001, Postgres :5432
- Per package: `typecheck` · `test` (see each package AGENTS.md)
- Hermetic e2e (own DB, ports 3100/3101/5433): `./scripts/e2e.sh`

## Map
- `server/` — Fastify API, DB, adapters, repo-intel indexer → server/AGENTS.md
- `client/` — Next.js studio UI → client/AGENTS.md
- `reviewer-core/` — pure engine: diff → prompt → LLM → grounded findings → reviewer-core/AGENTS.md
- `agent-runner/` — the reviewer for GitHub Actions: one bundled script copied into a target repo → agent-runner/AGENTS.md
- `mcp/` — local stdio MCP server, HTTP client of the API (not started by dev.sh) → mcp/AGENTS.md
- `e2e/` — deterministic browser flows on seeded data → e2e/AGENTS.md
- `evals/` — regression evals of our skills, subagents and project instructions → evals/AGENTS.md
- `docs/agent-prompts/` — reviewer system prompts (human-readable originals)
- `specs/` — cross-package feature specs; one-package specs go to `<package>/specs/` → specs/README.md
- `.github/workflows/` — one CI workflow per package, path-filtered

## Non-default conventions
- No workspace: each package has its own lockfile; cross-package code is shared
  through tsconfig path aliases, not published modules.
- Zod contracts (`@devdigest/shared`): `server/src/vendor/shared` is canonical;
  `client/src/vendor/shared` is a COPY — a contract change must land in both.
  reviewer-core, agent-runner and mcp import the server copy.
- A feature starts from an approved spec (`specs/` or `<package>/specs/`); a small change may skip
  it when the user says so.
- Before opening a PR (`gh pr create`) the user runs `/pr-self-review` (manual-only skill)
  on all open changes and its blockers get fixed; Claude Code enforces this with a
  PreToolUse hook (`.claude/settings.json`) — if it blocks you, ask the user to run it.

- After a change of a skill, a subagent or this file, measure it: `evals/README.md`. CI runs the evals of what a PR
  changed (`evals.yml`).
- A Claude Code hook (`.agents/hooks/pre-push-gate.sh`) runs the unit tests of changed packages before `git push` and
  blocks it when they fail; fix the cause, do not work around it.

## Insights loop
- After the user's prompt and BEFORE answering or starting work, read the `INSIGHTS.md` of every
  module the request is about or will touch; treat it as high-confidence guidance.
- At the end of a session/task, follow `.agents/skills/engineering-insights/SKILL.md`
  (Claude Code: `/engineering-insights`). It writes only insights that are
  significant AND not already in the file; if nothing qualifies, it writes nothing.
- Promote insights that became stable rules to that package's Gotchas.

## Gotchas
- Only Postgres runs in Docker; API and web run on the host.
- The DB schema already has every table for M1–M8; unused ones sit empty.
- Seed demo data (`acme/payments-api`, PR #482) is fake — no GitHub repo behind it.
- Keys from the Settings UI go to `~/.devdigest/secrets.json` and override `.env`.
  Only OpenRouter (default agent provider) + GitHub are needed to run reviews.
- Never `docker compose down -v` — it deletes the dev DB volume with real data.

## Do not touch without asking
- Security hardening: git env/config allowlists (`server/src/adapters/git/simple-git.ts`),
  Host check + loopback binding, `INJECTION_GUARD` (`reviewer-core/src/prompt.ts`).
- `server/src/db/migrations/` — generated by drizzle-kit, never hand-edited.

## Read when relevant (not loaded by default)
- README.md — architecture diagram, roadmap, setup
- TESTING.md — test philosophy, suite map, CI
- docs/agent-prompts/README.md — prompt assembly, severity/verdict rules
- docs/agent-prompts/choosing-a-model.md — model cost/quality trade-offs
