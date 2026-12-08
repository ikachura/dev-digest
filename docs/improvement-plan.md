# DevDigest — improvement plan

Audit of 2026-12-05 (branch `L02`). Three read-only passes against the project skills:
- **server/**: `onion-architecture` (+ `check-onion.mjs --all`), `fastify-best-practices`, `drizzle-orm-patterns`, `postgresql-table-design`, `security`;
- **client/**: `frontend-architecture`, `react-best-practices`, `next-best-practices`, `react-testing-library`;
- **cross-cutting**: `zod`, `typescript-expert`, contracts, tests, CI.

Spot-checked in code: C1, N2, D-INV, R-EFF, T-TSC, S1, F1, S2, DB-UQ. Items marked
*(traced)* were followed in code but not executed. Context: the app is local-first and
single-user (loopback + Host check), so "security" items are mostly correctness today
and become real risks with multiple users/workspaces.

Effort: **S** ≤ ½ day · **M** 1–2 days · **L** > 2 days.

## What is already good
- Import rules on the client hold: no `components/`/`lib/` → `app/`, `fetch` only in `lib/api.ts`, SSE only in `lib/hooks`.
- `reviewer-core` is pure and small (1,169 lines); server `platform/*` only re-exports it.
- TypeScript: `strict` + `noUncheckedIndexedAccess` in server/client/reviewer-core; ~0 real `any`, no `@ts-ignore`.
- Ports already exist (`vendor/shared/adapters.ts` → `adapters/` → `platform/container.ts`); onion check passes with 0 new violations.
- Host/Origin guard and loopback binding look sound (protected — not changed).

---

## Phase 1 — Quick wins: bugs and safety nets (all S) — ✅ DONE (2026-12-05, branch L02)

> Status: all 13 items implemented. Verification: server typecheck (src + tests) ok,
> 233/233 tests (unit + Testcontainers); client typecheck ok, 116/116; reviewer-core
> typecheck (src + tests) ok, 39/39; `scripts/check-shared-sync.sh` in sync; onion check
> 26 known / 0 new. Notable behavior change (S1): cancelling an unknown or foreign-workspace
> run now returns 404 instead of 200. e2e typecheck runs only in CI (no local e2e node_modules).

| ID | Problem | Evidence | Fix | Skill |
|---|---|---|---|---|
| C1 | Client copy of contracts drifted; nothing checks it | `diff -rq server/src/vendor/shared client/src/vendor/shared` → 5 files (`adapters.ts`, `eval-ci.ts`, `knowledge.ts`, `productionize.ts`, `trace.ts`); client lacks `'openrouter'` in provider unions | Copy server → client; add `scripts/check-shared-sync.sh` (`diff -r`) + CI job on both paths | AGENTS.md rule, zod |
| F1 | 500 responses leak internal error text (Postgres/SDK) | `server/src/app.ts:174-176` sends `e.message` | Send `"Internal error"` for status ≥ 500; keep detail in the log | fastify, security |
| F2 | Run body parsed by hand; bad `agentId` → 500 *(traced)* | `reviews/routes.ts:32` `RunRequest.parse(...)`; `agentId` is `z.string()` | Route `body` schema; `agentId: z.string().uuid()` (contract → both copies) | fastify, zod |
| S1 | Endpoints not scoped by workspace | `run.repo.ts:95-99` `cancelRunIfRunning` (no workspace filter); `getRunTrace` `:191`; `/runs/:id/events`; `repo-intel/routes.ts:38-55`; `getRepo` `pull.repo.ts:25`; `setSkills`/`linkSkill` | Add `workspaceId` to repo signatures + `where`; cross-workspace tests | security, AGENTS.md |
| S2 | Run event bus never frees memory; unknown run id hangs SSE | `platform/sse.ts:21-23,81` — maps never pruned, "briefly" has no timer | TTL cleanup after `complete`; 404 / immediate end for unknown or finished runs | security |
| D-INV | Deleting a review leaves PR list + timeline stale | `client/src/lib/hooks/reviews.ts:84-90` invalidates only `["reviews"]` (compare `useDeleteRun` `:67-72`) | Also invalidate `["pr-runs", prId]` + `refreshPullsLists(qc)` | frontend-arch §5, client INSIGHTS |
| R-EFF | `onDone` re-fires on every render after a run ends | `RunStatus.tsx:23-26` never resets `wasRunning`; parent passes inline `onRunDone` | Reset the ref after calling; hold `onDone` in a ref | react (effects) |
| N2 | No `error.tsx` / `not-found.tsx` / `loading.tsx` anywhere | `find client/src/app -name error.tsx …` → 0 | Root `error.tsx`, `global-error.tsx`, `not-found.tsx`; `loading.tsx` for PR list + PR detail | next (error-handling) |
| R-CSS | Known React border warning; comment says "all-longhand" but isn't | `FindingCard/styles.ts:9-13` | Per-side `border*Color`/`border*Width` | react |
| T-TSC | Server + reviewer-core tests never type-checked | `include: ["src/**/*.ts"]` in both tsconfigs, tests in `test/` | `tsconfig.test.json` + run it in `typecheck` | typescript |
| T-CI | CI path filters miss deps; e2e typecheck not in CI | `server-integration.yml`, `e2e-web.yml` don't watch `reviewer-core/**`; `client.yml` doesn't watch `server/src/vendor/shared/**` | Add paths; `npm run typecheck` in e2e job | — |
| F5 | Missing GitHub token on poll → 500 | `polling/routes.ts:28` | Map to 400 `github_unavailable` like the comments route | fastify |
| S3 | Secrets file: perms only on create, non-atomic write | `adapters/secrets/local.ts:47-48` | temp file + rename, `chmod 600` after write, dir `0o700` | security |

## Phase 2 — Data integrity (S–M)

| ID | Problem | Evidence | Fix | Skill |
|---|---|---|---|---|
| D1 | Multi-step writes without transactions (only one `db.transaction` in the repo) | PR refresh delete+insert `pulls/routes.ts:245-279`; review persist `run-executor.ts:217-253`; agent version bump `agents/repository.ts:117-143` (race, lost snapshot hidden by `onConflictDoNothing` `:166`); `setSkills`; `deleteAgentRun`; settings upsert loop | `db.transaction(tx => …)` per repo method; atomic `version = version + 1 RETURNING` | drizzle |
| D2 | FK / hot-filter columns unindexed | `findings.review_id`, `reviews.pr_id/run_id`, `agent_runs(workspace_id, pr_id)`, `pr_files.pr_id`, `pr_commits.pr_id`, `agents.workspace_id`; composite for "latest review per agent" | Add indexes in schema → `pnpm db:generate` (never hand-edit migrations) | postgresql-table-design |
| DB-UQ | Settings unique index never conflicts for workspace rows → duplicates | `db/schema/core.ts:46` unique on nullable `user_id`; read/write keyed differently (`settings/routes.ts:33,55`) | `NULLS NOT DISTINCT` (PG15+) and one consistent scope for read + write | postgresql |
| D4 | Missing FKs / CHECKs | `reviews.agent_id`, `reviews.run_id` no FK; `severity`, `agent_runs.status`, `pull_requests.status` free text | Add FKs + `check()` constraints (generated migration) | postgresql |
| D3 | N+1 queries | agent names per review `reviews/service.ts:165-170`; per-PR upserts in pulls + polling | `inArray` / join; one multi-row upsert with `excluded.*` | drizzle |
| Z1 | Client trusts API JSON blindly | `client/src/lib/api.ts:62` `as T` | Optional schema arg → `Schema.parse` for core queries | zod |

## Phase 3 — Architecture refactors (M–L)

| ID | Problem | Evidence | Fix | Skill |
|---|---|---|---|---|
| A1 | Drizzle + business logic in 4 route files (8 of 26 baseline violations) | `pulls/routes.ts` 387 lines (list handler ~195 lines with GitHub sync, backfill, scoring); `settings`, `polling`, `workspace` routes | `pulls/repository.ts` + `PullSyncService` shared by pulls & polling; summary rule → `pulls/helpers.ts` + unit test; `SettingsRepository/Service`; workspace → `repos/service` | onion §4 |
| F4 | `GET /repos/:id/pulls` syncs GitHub on every (polled) read | `pulls/routes.ts:47-112` | Sync only in `POST /poll` or a job; GET read-only (comes with A1) | fastify |
| A3 | Application imports concrete adapters / schema | `reviews/diff-loader.ts`, `run-executor.ts:5-6`, `repo-intel/{service,pipeline/*}` | `AstGrep`, `CodeExtractor` ports + `container.*()`; pure diff parser → domain | onion §2 |
| A2/A4/A5 | Domain imports DB types; auth adapter imports seed; reviews uses `agentsRepo` | `repos/helpers.ts:2`; `adapters/auth/local.ts:5`; `reviews/service.ts:35` | Plain types in `types.ts`; constants → `db/constants.ts`; go through `AgentsService` | onion |
| A6 | Oversized server files | `repo-intel/service.ts` 765, `repo-intel/repository.ts` 618, `adapters/astgrep/index.ts` 641, `run-executor.ts` 437 (`runOneAgent` ~190) | Split per entity (`repository/*.repo.ts`), split `runOneAgent` into run/persist/trace | onion, fastify |
| F3 | No response schemas | `grep "response:"` → 0 | Add shared DTOs as `response` schemas | fastify |
| N1 | Whole pages are client components | `app/page.tsx`, `onboarding`, `agents/[id]`, `repos/[repoId]/pulls`, `[number]/page.tsx` | Thin server `page.tsx` + client `<…View>` (pattern already used by settings/agents list) | frontend-arch §6, next |
| N3 | One `<Suspense fallback={null}>` around the whole app | `app/layout.tsx:29` | Suspense with skeletons around leaf views using `useSearchParams` | next |
| D-KEYS | Query keys/invalidation inline in a page | `[number]/page.tsx:45-59` | `useInvalidatePrRuns` / `prKeys` factory in `lib/hooks/reviews.ts` | frontend-arch §5 |
| A-SPLIT | Oversized client components | `RunHistory.tsx` 289 (IIFE in JSX `:208-243`), `FindingsPopover.tsx` 230 | `CommitRow`, `RunRow`, `RunFindingsSummary`; helpers/styles out | frontend-arch §4 |
| R3 | Effect copies props into 9 states | `ConfigTab.tsx:29-39` | `<ConfigTab key={agent.id}>`, `useReducer` | react |

## Phase 4 — UX quality: i18n + accessibility (S–M)

| ID | Problem | Evidence | Fix |
|---|---|---|---|
| I1 | ~15 files with hardcoded English | `app/page.tsx:22-40`, `[number]/page.tsx`, `FindingsTab.tsx:89-155`, `agents/[id]/page.tsx`, `AddRepoView.tsx`, `ReviewRunAccordion.tsx`, `window.confirm` texts | `messages/en/*.json` + `useTranslations` (pair with N1 per file) |
| I2 | Clickable `div`s, no keyboard | `FindingCard.tsx:56`, `FileCard.tsx:57`, `AgentCard.tsx:30`, `PromptBlock`, `ToolCallRow`, `TraceSection`; `RunHistory.tsx:274` `span role=button` w/o tabIndex | `<button type="button" aria-expanded>`; `IconBtn` |
| I3 | Buttons nested in `role="button"` | `ReviewRunAccordion.tsx:74-134` | Toggle only on title/chevron; actions beside |
| I4/I5 | Two `<h1>`; `window.confirm`; hand-rolled icon buttons | `agents/[id]/page.tsx:69,105`; 4 confirm sites; `RunHistory`, `ReviewRunAccordion` | `h2`; `@devdigest/ui` `Modal`; `IconBtn` |

## Phase 5 — Tests

| ID | Gap | Fix |
|---|---|---|
| T-SRV | Untested routes: `GET /pulls/:id`, `PUT /settings`, `/workspace`, `index-state`, `resync`, cancel/delete run, delete review, active runs, skills, provider models, repo refresh/delete; units: `LocalSecretsProvider`, `JobRunner`, `RunBus`, executor persist/fail paths | Route tests via `app.inject` + mocks; workspace-isolation tests for S1 |
| T-CLI | No tests: `FindingsTab`, `PrDetailHeader`, `AddRepoView`, `ConfigTab`, `CreateAgentModal`, `InlineComposer`, diff-viewer, pages; SSE hook `useRunEvents` only mocked | Forms + FindingsTab first; fake `EventSource` test for `useRunEvents`; shared `test/render.tsx` (12 copies of `renderWithIntl`) |
| T-RC | reviewer-core: `reduce`, `grounding`, `structured`, `openrouter` tested only indirectly; `--passWithNoTests` hides a broken glob | Direct unit tests; drop `--passWithNoTests` |
| T-E2E | No e2e flow runs a review | Flow with `MockLLMProvider` behind an env flag |
| T-RTL | `fireEvent`/`querySelector` instead of `userEvent`/role queries | Role queries now; `user-event` once installs work |

## Housekeeping (S)
- Mark shipped specs: `m1-run-cost-badge.md`, `hw1-*.md` have all checkboxes unchecked though merged.
- `/showcase` route referenced in comments/README but doesn't exist (`components/showcase/Showcase.tsx:2`).
- Mixed `@/` vs 7-level relative imports in client; `lib/hooks/index.ts` `export *` barrel.
- Duplicated PR DTO mapping (`pulls/routes.ts:194-219` vs `286-313`) and PR upsert (pulls vs polling) — removed by A1.
- After fixes, shrink the onion baseline: `check-onion.mjs --update-baseline`.

## Not proposed (protected — ask first)
- `INJECTION_GUARD` / `wrapUntrusted` (`reviewer-core/src/prompt.ts:48-51`): closing-tag escaping is exact-match only (case/space variants not escaped) — flag for the owner.
- `server/src/adapters/git/simple-git.ts` allowlists — not audited (also has a local uncommitted patch).
- Migrations: only via `pnpm db:generate`. Phase 2 schema changes need it.

## Blocked on this machine
Adding dependencies (`@testing-library/user-event`, `eslint-plugin-boundaries`) — installs
fail against the Wix mirror (see `AGENTS.local.md`). Everything else uses what is installed.

## Suggested order
1. Phase 1 as one PR (≈2–3 days, mostly S, each item independent).
2. D1 + D2 + DB-UQ (data integrity) — one PR with one generated migration.
3. A1 + F4 + D3 (pulls/polling/settings refactor) — removes 8 baseline violations.
4. Client N1 + I1 per page, then I2/I3, then A-SPLIT.
5. Tests alongside each step; T-TSC first so new tests are type-checked.
