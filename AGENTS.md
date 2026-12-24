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
- Subagents: `.agents/agents/<name>.md` (canonical); `.claude/agents` is a symlink to it
  for Claude Code. Model/effort sit in each frontmatter: Opus for `planner` (high),
  `brainstorm`, `architecture-reviewer`, `implementer-*` (medium); Sonnet for `researcher`,
  `plan-verifier` (medium), `test-writer-*`, `doc-writer` (low). The plan gives each unit a
  `model:` — pass it as the Agent `model` override (Sonnet for mechanical units).
  - `researcher` — read-only (repo + web), structured sourced report; use it for research
    instead of reading widely yourself.
  - `brainstorm` — read-only; before planning, generates 3–5 genuinely different options,
    scores them on weighted criteria and recommends one (Best-of-N) for the planner.
  - `planner` — read-only; turns a request/spec into a plan of work units with disjoint
    file ownership, grouped into waves. Save its plan into `specs/` before implementing.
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
  - Flow: (`researcher` / `brainstorm` →) `planner` → save plan to `specs/` → implementers
    (+ test-writers) wave by wave → `architecture-reviewer` + `plan-verifier` → fix FAIL
    items → `doc-writer` → user runs `/pr-self-review`.
  - Token budget: research the repo once. Run one `researcher` (repo + web together);
    add `brainstorm` only when several approaches are genuinely open. Hand their reports
    to `planner`, which reuses them instead of exploring again. Give `plan-verifier` the
    check results already run on the current tree (and the architecture-reviewer report)
    so it cites them instead of re-running whole suites.
- Before editing inside a package, read that package's `AGENTS.md` (listed in Map).
  Not every agent loads nested files on its own.
- Skills: `.agents/skills/<name>/SKILL.md` (canonical); `.claude/skills` is a symlink
  to it for Claude Code. When a rule here names a skill, open its `SKILL.md` and follow it.

## Stack
Node 22+ · TypeScript 5 (ESM) · Fastify 5 · Drizzle ORM + postgres-js ·
Postgres 16 + pgvector (Docker) · Next.js 15 / React 19 · TanStack Query ·
Zod 3 · Vitest 2. pnpm for `server/` + `client/`, npm for `reviewer-core/`, `mcp/` + `e2e/`.

## Commands
- Whole stack: `./scripts/dev.sh` (`--no-seed` · `--no-client` · `--db-only`)
  → web :3000, API :3001, Postgres :5432
- Per package: `typecheck` · `test` (see each package AGENTS.md)
- Hermetic e2e (own DB, ports 3100/3101/5433): `./scripts/e2e.sh`

## Map
- `server/` — Fastify API, DB, adapters, repo-intel indexer → server/AGENTS.md
- `client/` — Next.js studio UI → client/AGENTS.md
- `reviewer-core/` — pure engine: diff → prompt → LLM → grounded findings → reviewer-core/AGENTS.md
- `mcp/` — local stdio MCP server, HTTP client of the API (not started by dev.sh) → mcp/AGENTS.md
- `e2e/` — deterministic browser flows on seeded data → e2e/AGENTS.md
- `docs/agent-prompts/` — reviewer system prompts (human-readable originals)
- `specs/` — feature specs, one file per feature (cross-package)
- `.github/workflows/` — one CI workflow per package, path-filtered

## Non-default conventions
- No workspace: each package has its own lockfile; cross-package code is shared
  through tsconfig path aliases, not published modules.
- Zod contracts (`@devdigest/shared`): `server/src/vendor/shared` is canonical;
  `client/src/vendor/shared` is a COPY — a contract change must land in both.
  reviewer-core and mcp import the server copy.
- A feature starts from a spec in `specs/`.
- Before opening a PR (`gh pr create`) the user runs `/pr-self-review` (manual-only skill)
  on all open changes and its blockers get fixed; Claude Code enforces this with a
  PreToolUse hook (`.claude/settings.json`) — if it blocks you, ask the user to run it.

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
