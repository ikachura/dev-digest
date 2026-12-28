# DevDigest

This is my extended version of the [DevDigest starter](https://github.com/ai-agentic-engineering-neo/dev-digest),
an AI pull request review tool. On top of it I built multi-agent review, an eval
pipeline for the reviewer agents, export to CI, and an MCP server, working with AI
coding agents throughout. The CI runner and the harness in `evals/` began as code
from the upstream course branches, which I then extended.

DevDigest runs on your machine: import a pull request from GitHub, run one or more
review agents on it, and get structured findings that are checked against the diff.
The starter covers the basic path, importing a PR and running an agent review on it.
The [_Roadmap_](#roadmap) lists the milestones that extend it.

Several standalone packages (no monorepo workspace — each has its own
`package.json` and lockfile; cross-package code is shared through tsconfig path
aliases, not published modules):

| Folder           | Package                     | What it is                                            | Port |
|------------------|-----------------------------|-------------------------------------------------------|------|
| `server/`        | `@devdigest/api`            | Fastify API + Drizzle/Postgres (pgvector)             | 3001 |
| `client/`        | `@devdigest/web`            | Next.js 15 web app (the studio)                       | 3000 |
| `reviewer-core/` | `@devdigest/reviewer-core`  | Pure review engine: diff → prompt → LLM → findings    | —    |
| `e2e/`           | `@devdigest/e2e`            | Deterministic browser e2e (agent-browser)             | —    |
| `agent-runner/`  | `@devdigest/agent-runner`   | Reviewer for GitHub Actions, bundled into one script  | —    |
| `evals/`         | `@devdigest/evals`          | Regression evals of our skills, subagents and instructions | —    |
| `mcp/`           | `@devdigest/mcp`            | Local stdio MCP server, HTTP client of the API        | —    |
| `server/src/vendor/shared` | `@devdigest/shared` | Zod contracts shared across every package             | —    |

`repo-intel` (the codebase indexer that powers the **Indexed** badge and feeds
project context into reviews) lives inside the server at
[`server/src/modules/repo-intel`](server/src/modules/repo-intel). Only
**Postgres** runs in Docker; the API and web app run on the host via `pnpm dev`.

## Architecture

```mermaid
flowchart LR
  subgraph Studio["Local studio (your machine)"]
    WEB["client/<br/>Next.js · :3000"]
    API["server/<br/>Fastify · :3001"]
    PG[("Postgres<br/>pgvector")]
    WEB -->|"REST /repos /pulls /agents /runs …"| API
    API --> PG
    MCP["mcp/<br/>MCP server"]
    MCP -->|"REST (loopback)"| API
  end

  MCPC["MCP client<br/>Claude Code · Inspector"] -->|"stdio"| MCP

  CI["target repository<br/>GitHub Actions + agent-runner/"]
  API -->|"export PR · read results (GitHub)"| CI

  CLONE["git clone (add repo)"] --> INDEX["repo-intel<br/>index symbols + import graph<br/>→ repo map"]
  API --> CLONE
  INDEX -->|"repo map = review context"| ENGINE

  ENGINE["reviewer-core/<br/>diff + repo map → prompt → LLM<br/>→ structured findings → grounding gate"]
  LLM["LLM<br/>OpenAI · Anthropic · OpenRouter"]
  API -->|"run review"| ENGINE
  ENGINE --> LLM

  SHARED["@devdigest/shared<br/>Zod contracts"]
  SHARED -.->|"one schema, every package"| WEB
  SHARED -.-> API
  SHARED -.-> ENGINE
  SHARED -.-> MCP
```

The review flow end to end: **add a repo** → server clones it and `repo-intel`
indexes it (the **Indexed** badge) → **import PRs** from GitHub → open a PR and
**Review** → `reviewer-core` assembles a prompt from the diff + the repo map,
calls the LLM, validates every finding against the diff (the **grounding gate**
drops hallucinated line references), and persists structured findings with a
severity and score. The studio runs locally; its outbound calls go to GitHub (PR data,
and for Export to CI the export pull request and run results) and to the LLM (via
OpenRouter). An exported agent also runs in the target repository's GitHub Actions.

Each package has its own README with deeper diagrams:
[`client`](client/README.md) (UI route map) ·
[`server`](server/README.md) (API map) ·
[`reviewer-core`](reviewer-core/README.md) (review pipeline) ·
[`e2e`](e2e/README.md) ·
[`mcp`](mcp/README.md) (MCP tools).

## What works on day 1

- **Local launch** — one command brings up Postgres (Docker) + API + web.
- **Settings** — store your LLM API key (OpenAI / Anthropic) and GitHub token.
- **Add repository** — paste a repo URL; the server clones and indexes it.
- **Import pull requests** — pull open PRs and their diff, commits, body, and linked issue.
- **View diff** — GitHub-like diff in the browser.
- **Agents** — two built-in reviewers (General + Security); create/edit your own (model + system prompt).
- **Run a review** — single-pass analysis returning structured findings (severity + score), with the grounding gate and repo-map context working from the start.
- **Multi-agent review** (M7) — choose up to 10 agents on the PR page or on the Multi-Agent Review screen and run them in parallel; the results page shows them in columns or tabs, with total time and cost and the places where they agree or disagree. Findings are matched by file, lines, category and title words, with no model call ([`specs/SPEC-08-multi-agent-review.md`](specs/SPEC-08-multi-agent-review.md)).
- **Smart Diff** (M3) — the Files changed tab groups files by role (core → tests → wiring → docs → boilerplate), shows review findings on their diff lines, and keeps the original GitHub order one click away ([`specs/hw03-smart-diff.md`](specs/hw03-smart-diff.md)). An existing dev DB needs `pnpm db:seed` once for the new demo PR #482 data.
- **PR intent** (M3) — the Overview tab shows why the PR exists (intent, scope, risk areas, basis/confidence, sources incl. linked issues and plans/specs), derived by one cheap-model call and cached; every review prompt gets it as `## PR intent (derived)`.
- **Blast radius** (M4) — the Overview tab shows which symbols the PR's files declare, who calls them (`file:line`) and which endpoints and crons depend on them, read from the ready `repo-intel` index without a model call ([`specs/hw04-blast-radius.md`](specs/hw04-blast-radius.md)).
- **Project context** (M5) — attach markdown documents from a repository's `specs/`, `docs/` and `insights/` folders to agents and skills; reviews of that repository get them as untrusted project rules, and the run trace shows what was read, cut or skipped. A Project Context page browses and refreshes them ([`specs/SPEC-01-project-context-folder.md`](specs/SPEC-01-project-context-folder.md)).
- **Onboarding tour** (M5) — a saved five-part tour of an unfamiliar repository: architecture overview, critical paths, how to run it, a reading order by import rank, and first tasks. Code picks every file and command; one model call explains them ([`specs/SPEC-02-onboarding-generator.md`](specs/SPEC-02-onboarding-generator.md)).
- **PR Brief** (M5) — on request, the Overview tab gets a summary, risk areas and places to read first, with links into Files changed. One model call writes it from saved facts without seeing the diff's code; code checks every file and line, and the brief names what it was made without ([`specs/SPEC-03-pr-brief.md`](specs/SPEC-03-pr-brief.md)).
- **Agent performance** (M7, M8) — the Agent Performance screen compares all agents over 1 day, 30 days or a custom range (runs, cost, accept rate, cost by agent and model), and each agent has a Stats tab with the same numbers, its findings, skills and run history. It reads saved runs only, with no model call ([`specs/SPEC-06-agent-performance.md`](specs/SPEC-06-agent-performance.md)).
- **Evals for reviewer agents** (M6) — turn an accepted or dismissed finding into a test case (or write one by hand), run an agent on its fixed set of cases, and compare two runs: recall, precision and grounding pass rate are counted by code, not by a model. See the Eval Dashboard (`/eval`, `/eval/:agentId`) and the agent's Evals tab (`/agents/:id?tab=evals`) ([`specs/SPEC-11-eval-pipeline.md`](specs/SPEC-11-eval-pipeline.md)). These evals measure the **product's** reviewers; [`evals/`](evals/README.md) is a different thing, the harness evals of the skills, subagents and instructions we build this repository with ([`specs/SPEC-10-harness-evals.md`](specs/SPEC-10-harness-evals.md)).
- **Export to CI** (M6) — a wizard on the agent's CI tab puts the agent and a runner into a repository through a pull request (or a zip); GitHub Actions then reviews every PR there, the check can block a merge, and the CI Runs page shows the results. Setup: [`docs/export-to-ci.md`](docs/export-to-ci.md), rationale: [`specs/SPEC-09-export-to-ci.md`](specs/SPEC-09-export-to-ci.md).
- **MCP server** (M4) — an MCP client can list reviewers, run one on a PR, read findings and conventions, and get a PR's blast radius ([`mcp/README.md`](mcp/README.md)). `scripts/dev.sh` does not start it; the client does, and the API must be running.

**Outside this repository:** the general part of our agent workflow is published as Claude Code plugins in
[dev-digest-ai-marketplace](https://github.com/ikachura/dev-digest-ai-marketplace), with a
[catalog site](https://ikachura.github.io/dev-digest-ai-marketplace/)
([`SPEC-04`](specs/SPEC-04-ai-marketplace-plugins.md), [`SPEC-05`](specs/SPEC-05-marketplace-catalog-site.md),
[`SPEC-07`](specs/SPEC-07-catalog-site-design.md)). This repository keeps its own agents in `.agents/`.

## Roadmap

These are intentionally **not** in the starter — each milestone adds one back:

| Milestone | You build |
|--------|-----------|
| M1 | Run cost badge · severity filter on findings |
| M2 | Skills in the product · Conventions extractor |
| M3 | Intent layer (done: Intent card + `## PR intent (derived)` prompt slot, [`specs/m3-intent-layer.md`](specs/m3-intent-layer.md)) · Smart Diff (done: [`specs/hw03-smart-diff.md`](specs/hw03-smart-diff.md)) |
| M4 | `devdigest-mcp` server (done: [`mcp/README.md`](mcp/README.md), [`specs/m4-mcp-server.md`](specs/m4-mcp-server.md)) · Blast Radius, reads `repo-intel` (done: [`specs/hw04-blast-radius.md`](specs/hw04-blast-radius.md)) |
| M5 | Project Context Folder (done: [`specs/SPEC-01-project-context-folder.md`](specs/SPEC-01-project-context-folder.md)) · Onboarding generator (done: [`specs/SPEC-02-onboarding-generator.md`](specs/SPEC-02-onboarding-generator.md)) · PR Brief card (done: [`specs/SPEC-03-pr-brief.md`](specs/SPEC-03-pr-brief.md)) |
| M6 | Eval pipeline (done: [`specs/SPEC-11-eval-pipeline.md`](specs/SPEC-11-eval-pipeline.md)) · Secret/Phantom gates · Plan Verifier · Export to CI (done: [`specs/SPEC-09-export-to-ci.md`](specs/SPEC-09-export-to-ci.md), [guide](docs/export-to-ci.md)) |
| M7 | Multi-agent review (done: [`specs/SPEC-08-multi-agent-review.md`](specs/SPEC-08-multi-agent-review.md)) · Run Trace / Live Log · Persistent memory · per-agent stats (done: the agent Stats tab, [`specs/SPEC-06-agent-performance.md`](specs/SPEC-06-agent-performance.md)) |
| M8 | Plugin export/import · Agent performance dashboard (done: [`specs/SPEC-06-agent-performance.md`](specs/SPEC-06-agent-performance.md)) · weekly digest |

## Prerequisites

- **Node** ≥ 22 · **pnpm** ≥ 10 (`npm i -g pnpm`) · **Docker** (for Postgres)

## Quick start (from zero)

```sh
./scripts/dev.sh
```

This script:
1. starts Postgres (`docker compose up -d`) and waits until it's healthy,
2. creates `server/.env` and `client/.env` from `.env.example` if missing,
3. installs deps in `server/` and `client/` (only when `node_modules` is absent),
4. applies DB migrations and seeds demo data,
5. launches the API (`:3001`) and the web app (`:3000`).

Open **http://localhost:3000**. Press **Ctrl-C** to stop the dev servers —
Postgres keeps running (`docker compose down` to stop it).

Flags: `--no-seed` · `--no-client` · `--db-only` · `--help`.

> Add your keys in `server/.env` (`OPENAI_API_KEY` / `ANTHROPIC_API_KEY`,
> `GITHUB_TOKEN`) or via the Settings UI at runtime.

## Manual steps (what the script does)

```sh
docker compose up -d                                   # Postgres + pgvector

cd server && pnpm install
pnpm db:migrate          # apply migrations (NOT run automatically on boot)
pnpm db:seed             # idempotent demo data (optional)
pnpm dev                 # API on :3001

cd ../client && pnpm install && pnpm dev               # web on :3000
```

## Useful scripts

`server/`: `dev` · `build` · `db:migrate` · `db:seed` · `db:generate` · `test` · `typecheck` · `verify:l06`
(unit/integration split: `pnpm exec vitest run --exclude '**/*.it.test.ts'` / `pnpm exec vitest run .it.test`)
`client/`: `dev` · `build` · `start` · `test` · `typecheck`
`agent-runner/` (npm): `build` · `test` · `typecheck`
`mcp/` (npm): `start` · `test` · `typecheck` · `token-audit`

## Working with AI agents

Agent rules live in `AGENTS.md` (root + one per package), read by Codex and other
agents; each `CLAUDE.md` just imports it (`@AGENTS.md`) for Claude Code. Skills are in
`.agents/skills/` (symlinked as `.claude/skills` for Claude Code). Machine-specific notes go in the
git-ignored `AGENTS.local.md`.

## Testing & CI

One test suite per package, each gated by its own GitHub Actions workflow with a
path filter — full strategy in **[`TESTING.md`](TESTING.md)**.

| Suite | Workflow | Needs Docker |
|-------|----------|--------------|
| client (vitest + jsdom) | `client.yml` | no |
| server unit (hermetic) | `server-unit.yml` | no |
| server integration (real Postgres) | `server-integration.yml` | yes |
| reviewer-core (engine) | `reviewer-core.yml` | no |
| agent-runner (GitHub Actions reviewer) | `agent-runner.yml` | no |
| mcp (MCP server) | `mcp.yml` | no |
| evals (skills, agents, instructions) | `evals.yml` | no |
| web e2e (agent-browser, real stack) | `e2e-web.yml` | yes |

Server tests split by filename: `*.it.test.ts` are DB-backed (testcontainers
Postgres); everything else is hermetic. The browser e2e flows live in
[`e2e/`](e2e/README.md) and run deterministically (no LLM).

`pnpm verify:l06` (in `server/`) checks the eval pipeline of the product with no model, network or Docker
([`TESTING.md`](TESTING.md#eval-pipeline-check-verifyl06)).

## Troubleshooting

- **`relation ... does not exist` / API errors on first run** — migrations weren't
  applied. The server does **not** migrate on boot: run `cd server && pnpm db:migrate`.
- **Port 5432 already in use** — another Postgres is running. Stop it, or change the
  host port in `docker-compose.yml`.
- **`vector` type errors** — the pgvector extension is enabled by migration `0000`;
  make sure migrations ran against the Dockerized DB, not a different one.
- **Reset everything** — `docker compose down -v` drops the volume, then re-run
  `./scripts/dev.sh`.

## License

[MIT](LICENSE) — fork it, extend it, run it inside your own company. The only
requirement is that the copyright notice travels with the copy.

You are welcome to copy this version and use it for your own projects and at work.
To build the features yourself, milestone by milestone, begin with the
[upstream starter](https://github.com/ai-agentic-engineering-neo/dev-digest).
