---
name: onion-architecture
description: Enforces Onion Architecture in server/ modules (Fastify + Drizzle + adapters) — which layer a file belongs to, what it may import, where domain logic, use cases, DB queries, external API calls and HTTP handling go, plus a mandatory import check. Use when adding or changing anything in server/src/modules, server/src/adapters or server/src/db, when a route or service grows, or when reviewing server code.
---

# Onion Architecture (server/)

Dependencies point **inward only**. Inner layers know nothing about outer ones.

```
        ┌────────────────────────────────────────────────────┐
        │ Composition root: app.ts · platform/container.ts   │  wires everything
        │ ┌────────────────────────────────────────────────┐ │
        │ │ Presentation: modules/*/routes.ts, _shared/    │ │  Fastify, Zod, HTTP codes
        │ │ Infrastructure: repository.ts, adapters/, db/  │ │  Drizzle, Octokit, LLM SDKs, git
        │ │ ┌────────────────────────────────────────────┐ │ │
        │ │ │ Application: service.ts, executors,pipeline│ │ │  use cases, orchestration
        │ │ │ ┌────────────────────────────────────────┐ │ │ │
        │ │ │ │ Domain: helpers/constants/types/status │ │ │ │  pure rules + contracts
        │ │ │ │ @devdigest/shared (DTOs + PORTS)       │ │ │ │
        │ │ │ │ @devdigest/reviewer-core, errors.ts    │ │ │ │
        │ │ │ └────────────────────────────────────────┘ │ │ │
        │ │ └────────────────────────────────────────────┘ │ │
        │ └────────────────────────────────────────────────┘ │
        └────────────────────────────────────────────────────┘
```

Presentation and Infrastructure are both outer ring: neither imports the other.

## 1. Layer = file role (no folder restructure)

| Layer | Files | Holds |
|---|---|---|
| **Domain** | `modules/*/helpers.ts`, `constants.ts`, `types.ts`, `status.ts`, `*.domain.ts`, `domain/**`; `vendor/shared/**` (contracts + port interfaces in `adapters.ts`); `platform/errors.ts`; `@devdigest/reviewer-core` | pure functions, business rules, DTO mapping, domain errors, port interfaces |
| **Application** | `modules/*/service.ts` and every other module file not listed elsewhere (`run-executor.ts`, `diff-loader.ts`, `findings.ts`, `pipeline/**`) | use cases: load via repository/ports → apply domain rules → persist/emit |
| **Infrastructure** | `modules/*/repository.ts`, `repository/**`, `*.repo.ts`; `adapters/**`; `db/**` | Drizzle queries, row↔domain mapping, SDK clients implementing ports |
| **Presentation** | `modules/*/routes.ts`, `modules/_shared/**` | Zod schemas, `getContext`, call ONE service method, map errors → HTTP |
| **Composition** | `app.ts`, `server.ts`, `platform/container.ts`, `modules/index.ts`, `modules/*/index.ts`, `db/seed*`/`backfill*`/`migrate*` | wiring, DI, CLI scripts — may import anything |

`platform/*` (jobs, sse, resilience, prompts, grounding…) is a shared toolkit: usable by
application and infrastructure, never by domain.

## 2. Import rules (checked by the script)

| From \ may NOT import | Forbidden |
|---|---|
| Domain | Fastify, Drizzle, `postgres`, SDKs (Octokit, OpenAI, Anthropic, simple-git, pino); any application/infrastructure/presentation/platform/composition file |
| Application | Fastify, Drizzle, `postgres`, SDKs; `db/**` (schema, client, rows); concrete `adapters/**`; routes; composition (value imports) |
| Infrastructure | Fastify; services, routes, composition |
| Presentation | Drizzle, `postgres`, SDKs; `db/**`; `adapters/**`; repositories; composition (value imports) |

Allowed exception: `import type { Container } from '../../platform/container.js'` in
application/presentation — the container is the DI contract, a bag of ports.

Accepted deviation, correct code: a service imports, constructs and calls the repository of its OWN module
(`./repository.js`, `new AgentsRepository(container.db)` in `modules/agents/`). It is the module's persistence port.
Data of ANOTHER module comes only through the service of that module: `modules/reviews/service.ts` calls
`AgentsService`, and an import of `../agents/repository.js` there is a violation.

## 3. Where does X go?

| You need to… | Layer / file |
|---|---|
| Express a business rule (score, verdict, status, "latest review per agent") | Domain — `helpers.ts`/`status.ts` or reviewer-core; pure, unit-tested |
| Add a constant / enum / default | Domain — `constants.ts` |
| Map a DB row to a DTO | Infrastructure (repository returns domain/DTO shapes) or a pure domain mapper that takes plain data — never `typeof table.$inferSelect` in domain |
| Run a use case (several steps, transactions, events) | Application — `service.ts` (or `<thing>-executor.ts` when long) |
| Query or write Postgres | Infrastructure — `repository.ts` (`repository/<entity>.repo.ts` when large) |
| Call GitHub / LLM / git / ripgrep / tokenizer | Port interface in `vendor/shared/adapters.ts` → implementation in `adapters/<name>/` → exposed via `container.<port>()` → used by application |
| Validate input, auth context, HTTP status | Presentation — `routes.ts` with Zod schemas; throw/catch domain errors (`NotFoundError`, `AppError`) |
| Wire a new adapter or module | Composition — `platform/container.ts`, `modules/index.ts` |

## 4. Recipes

**New endpoint:** Zod schema + handler in `routes.ts` → one `service` method → repository
method(s) → domain helpers. The handler has no `if` business logic and no queries.

**New external integration:** define the port interface in `server/src/vendor/shared/adapters.ts`
(contract change ⇒ also `client/src/vendor/shared` if exported there) → implement in
`adapters/<name>/<impl>.ts` → add a mock to `adapters/mocks.ts` → register in
`platform/container.ts` → consume through `container.<name>()` in a service. Never
`new SomeSdkClient()` inside a module.

**Logic found in a route:** move the query into the module's repository, the orchestration
into the service, the rule into `helpers.ts`; route keeps validation + one service call.

## 5. Mandatory check

Run from the repo root after any change in `server/src` and before finishing:

```bash
~/.nvm/versions/node/v24.22.2/bin/node .agents/skills/onion-architecture/scripts/check-onion.mjs
```
(any Node 18+ works; the path above avoids the nvm lazy-load shim on this machine)

- Exit 1 = you added a NEW violation → fix the code, don't touch the baseline.
- `--all` lists known violations too; fixing one → run `--update-baseline` so the list
  shrinks. The baseline (`baseline.json`) must never grow.
- Known debt today (26): Drizzle queries in `pulls`, `settings`, `polling`, `workspace`
  routes; `repo-intel` and `reviews` importing concrete adapters / `db/schema`;
  domain helpers importing repository row types. When you touch one of these files,
  fix its violations in the same change if it's small.

## 6. Testing per layer

- Domain: plain Vitest unit tests, no mocks needed.
- Application: unit tests with `adapters/mocks.ts` ports and an in-memory/mocked repository.
- Infrastructure: `*.it.test.ts` against Postgres (testcontainers) — see server/AGENTS.md.
- Presentation: `app.inject()` route tests with a mocked container.
