---
name: layer-boundaries
description: "DevDigest `server/` only: flag code that breaks the module layering (routes → service → repository/adapters, pure domain) — queries or SDK calls in routes, Drizzle or concrete adapters in services, Fastify or DB types in domain helpers, one module calling another's repository. Ignore files outside `server/src`."
type: convention
---
# Layer boundaries (DevDigest server)

`server/src/modules/<name>/` follows Onion Architecture: dependencies point inward only.
Layer is decided by file role:

| Layer | Files | May not import |
|---|---|---|
| Presentation | `routes.ts`, `modules/_shared/**` | Drizzle, `postgres`, SDKs, `db/**`, `adapters/**`, repositories |
| Application | `service.ts`, `*-executor.ts`, `pipeline/**` | Fastify, Drizzle, `postgres`, SDKs, `db/**`, concrete `adapters/**`, routes |
| Infrastructure | `repository.ts`, `*.repo.ts`, `adapters/**`, `db/**` | Fastify, services, routes |
| Domain | `helpers.ts`, `constants.ts`, `types.ts`, `status.ts`, `vendor/shared/**` | anything framework, DB, SDK or outer-layer |

## Applies only when
The diff changes files under `server/src/`. Otherwise this skill does not apply.

## Flag (only lines the PR adds or changes)
- A Drizzle query (`db.select`, `db.insert`, `eq(...)`, a table import) in `routes.ts`.
- Business logic in a route handler: more than validation → one service call → status
  mapping (branches on domain state, loops, computing scores/verdicts).
- A service importing `drizzle-orm`, `db/schema`, `postgres`, Octokit/OpenAI/Anthropic/
  simple-git, or a concrete class from `adapters/` instead of using `container.<port>()`.
- `new SomeSdkClient(...)` inside a module — external clients come from the container.
- A domain helper importing Fastify, Drizzle row types (`typeof table.$inferSelect`), the
  container, or any service/repository.
- A service calling ANOTHER module's repository — it must call that module's service.
- A query not scoped by `workspaceId` from `getContext(container, req)`.

## Don't flag
- A service constructing its OWN module's repository (`new AgentsRepository(container.db)`).
- `import type { Container }` in routes/services.
- Composition files: `app.ts`, `platform/container.ts`, `modules/index.ts`, `db/seed*`.
- Existing violations on lines the PR doesn't touch (there is a known baseline).

## Report
- Severity: WARNING (architecture debt); CRITICAL only for a query missing workspace scoping.
- Name the file, the forbidden import or call, and where it belongs instead
  (query → `repository.ts`, rule → `helpers.ts`, orchestration → `service.ts`).
- Remind the author to run `node .agents/skills/onion-architecture/scripts/check-onion.mjs`.
