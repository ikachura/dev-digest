# Skills

Reusable AI skills that provide specialized knowledge and workflows. Canonical location is `.agents/skills/` (read by Codex and other AGENTS.md-based agents) with a symlink at `.claude/skills → ../.agents/skills` for Claude Code (add `.cursor/skills` the same way for Cursor). Shared with the team via version control.

## Catalog

| Skill | Scope | Description |
|-------|-------|-------------|
| [fastify-best-practices](fastify-best-practices/SKILL.md) | Backend | Fastify routes, plugins, JSON-schema validation, error handling |
| [drizzle-orm-patterns](drizzle-orm-patterns/SKILL.md) | Backend | Drizzle schema, queries, relations, transactions, migrations |
| [onion-architecture](onion-architecture/SKILL.md) | Backend | Onion layers for server/ modules + import checker script (project-specific, mandatory) |
| [postgresql-table-design](postgresql-table-design/SKILL.md) | Backend | Postgres schema design, data types, indexing, constraints |
| [next-best-practices](next-best-practices/SKILL.md) | Frontend | Next.js App Router, RSC boundaries, data fetching, optimization |
| [react-best-practices](react-best-practices/SKILL.md) | Frontend | React anti-patterns, state management, hooks rules |
| [frontend-architecture](frontend-architecture/SKILL.md) | Frontend | Where code goes in client/: folders, component split, constants/helpers/hooks, imports (project-specific) |
| [react-testing-library](react-testing-library/SKILL.md) | Frontend | General-purpose React Testing Library guide with Vitest |
| [unit-testing](unit-testing/SKILL.md) | Full-stack | Seven rules for plain `*.test.ts` files (vitest): fixed clock, clean-up, mocks at I/O, LLM answers by structure. Measured in `evals/` (project-specific) |
| [zod](zod/SKILL.md) | Full-stack | Zod schema validation, parsing, error handling, type inference |
| [typescript-expert](typescript-expert/SKILL.md) | Full-stack | Type-level programming, performance, tooling, migrations |
| [security](security/SKILL.md) | Full-stack | OWASP Top 10:2025, auth, injection, uploads, secrets |
| [pr-self-review](pr-self-review/SKILL.md) | Workflow | Pre-PR self-review: routes changed files to matching skills (UI→client, backend→server), runs checks, gates PR creation (project-specific) |
| [run-plan](run-plan/SKILL.md) | Workflow | Executes an approved plan: gates, units by mode, reviews, tests, live check, verifier, a commit per stage (project-specific) |
| [cross-model-review](cross-model-review/SKILL.md) | Workflow | Review of a plan by a model of another family, Codex CLI by default, before the user approves it (project-specific) |
| [workflow-retro](workflow-retro/SKILL.md) | Workflow | Manual retro of a multi-agent session: cost, tokens, models, agents, order, duplication, difficulties, proposals (project-specific) |
| [mermaid-diagram](mermaid-diagram/SKILL.md) | Shared | Mermaid diagrams in markdown (flowcharts, sequence, ERD, …) |

## What Are Skills?

Skills are modular packages that extend the AI agent with specialized knowledge and workflows. Unlike rules (always applied) or agents (invoked for specific tasks), skills are loaded on-demand when the agent determines they're relevant.

### Skills vs Rules vs Commands vs Agents

| Type | Scope | Loaded | Purpose |
|------|-------|--------|---------|
| **Rules** (`.mdc`) | Project conventions | Always or by file pattern | Persistent guardrails |
| **Commands** (`.md`) | User actions | On `/command` invocation | Slash commands |
| **Skills** (`.md`) | Domain knowledge | On-demand by agent | Specialized knowledge |
| **Agents** (`.md`) | Workflows | Via Task tool | Subagent orchestration |

## Creating New Skills

Each skill has:

- `SKILL.md` — Main skill file with rules and conventions (required)
- `examples.md` — Code examples showing good/bad patterns (recommended)
- `references.md` — Sources and rationale (optional)
