# Testing & CI strategy

DevDigest is five independent packages (no workspace), so testing is organised
as **one suite per package**, each with its own CI workflow, runner, and path
filter. A package's suite runs only when that package (or a package it depends
on at type-check time) changes.

## Philosophy — typological, not exhaustive

We do **not** chase line coverage. Each suite covers the *kinds* of things that
can break in that layer — one happy path plus the edge that actually matters per
workflow — and deliberately skips the rest. Concretely:

- **Test behaviour at the seams**, not implementation details. Routes, adapters,
  contracts, the review pipeline, the rendered component.
- **Mock the outside world.** LLMs, GitHub, and git are stubbed via
  `server/src/adapters/mocks.ts` so unit tests are hermetic and key-free.
- **One real integration per data-backed workflow**, against a real Postgres —
  not a mock DB — because the bugs there live in SQL, migrations, and wiring.
- **A few end-to-end browser flows** over the *main* user journeys, on seeded
  data, with no LLM in the loop.

If a test wouldn't catch a class of regression we care about, we don't write it.

## Suite map

| Suite | Package | Kind | Runner | Workflow | Docker? |
|-------|---------|------|--------|----------|---------|
| client | `client/` | component / unit (jsdom) | vitest | `client.yml` | no |
| server-unit | `server/` | unit (hermetic) | vitest | `server-unit.yml` | no |
| server-integration | `server/` | integration (real Postgres) | vitest | `server-integration.yml` | **yes** |
| reviewer-core | `reviewer-core/` | unit (engine) | vitest | `reviewer-core.yml` | no |
| agent-runner | `agent-runner/` | unit (hermetic) + bundle build | vitest, ncc | `agent-runner.yml` | no |
| mcp | `mcp/` | unit + stdio (hermetic) | vitest | `mcp.yml` | no |
| evals | `evals/` | unit (hermetic) + model evals of skills, agents, instructions | vitest | `evals.yml` | no |
| e2e web | `e2e/` | browser e2e (deterministic) | agent-browser + `run.ts` | `e2e-web.yml` | yes (stack) |

## What each suite covers

**client** — components render and react to interaction (React Testing Library
+ jsdom). `fetch` is mocked; no API, DB, or browser. Covers the PR-review
surface (list, diff, findings, run controls) and the agent editor. Smart Diff:
`findings.test.ts`, `FindingComment.test.tsx`, `FileCard.test.tsx`
`UnanchoredFindings.test.tsx` (`components/diff-viewer/`), `DiffTab/helpers.test.ts`,
`DiffTab/DiffTab.test.tsx`, the colocated tests under `DiffTab/_components/`
(`AllFilesToggle`, `DiffOrderToggle`, `SmartDiffGroup`), and
`lib/hooks/smart-diff.test.tsx` + `lib/hooks/finding-action.test.tsx`. Blast
radius: the colocated tests under `OverviewTab/_components/BlastCard/` (card
states, helpers, graph layout, index rebuild, prior PRs) and `lib/hooks/blast.test.tsx`.
Onboarding tour: `OnboardingView.test.tsx` (page, sections, polling) and
`components/app-shell/helpers.test.ts`. PR Brief: `OverviewTab/OverviewTab.test.tsx` (card states,
risks, review focus), the PR page's `page.test.tsx` (new head commit) and `helpers.test.ts` (target in
the address), and the target cases in `DiffTab.test.tsx` and `FileCard.test.tsx`. Agent performance:
`lib/period.test.ts`, `lib/hooks/agent-performance.test.tsx`, `components/agent-metrics/`
(`metrics.test.tsx`, `period-flow.test.tsx`), `AgentPerformanceView.test.tsx` and the
`AgentTable` / `CostBreakdown` helper tests, `StatsTab.test.tsx`, `agents/[id]/page.test.tsx`,
`components/app-shell/AppShell.test.tsx` (`syncPulls`) and the trace drawer tests in
`components/run-trace/`. Multi-agent review: `components/agent-picker/agent-picker.test.tsx`,
`RunReviewDropdown.test.tsx`, `lib/hooks/multi-agent.test.tsx` and the tests under
`repos/[repoId]/multi-agent/`. Export to CI: `ExportWizard.test.tsx`, `CiTab.test.tsx`,
`CiRunsView.test.tsx` and `lib/hooks/ci-runs.test.tsx`. Product evals: the tests under `app/eval/`,
`components/eval-case/`, `components/eval-runs/` and the agent editor's `EvalsTab/`.

**server-unit** — the DB-free majority: adapters, prompt assembly, grounding,
repo-intel ranking & indexing, pricing, route smoke, the intent layer (link
parsing, gate/budget/hash helpers, source resolver, service, routes, run
pre-work: `intent-*.test.ts`, `run-executor-intent.test.ts`), Smart Diff
(`smart-diff-classify.test.ts` role table, `smart-diff-domain.test.ts`,
`smart-diff-routes.test.ts` incl. 0 LLM calls; `seed-demo-pr.test.ts` patch/hunk
consistency and anchors), Blast radius (`blast-domain.test.ts`,
`blast-routes.test.ts`, `repo-intel-blast.test.ts`, `pr-history.test.ts`), the onboarding tour's rules, diagram and model message
(`onboarding-tour.test.ts`), the PR Brief's known lines, answer and reference checks, model input and
token budget (`brief-rules.test.ts`), index runs and jobs
(`repo-intel-resync.test.ts`, `repo-intel-concurrency.test.ts`,
`jobs-failure.test.ts`), the counting rules of agent performance
(`agent-performance-domain.test.ts`), the grouping of multi-agent findings and the parallel run
(`multi-agent-domain.test.ts`, `run-executor-parallel.test.ts`), Export to CI (`ci-files.test.ts`,
`ci-domain.test.ts`, `github-ci.test.ts`, `runner-bundle.test.ts`) and the SSRF-fenced
fetcher (`safe-fetch.test.ts`), and the product's eval pipeline (`eval-*.test.ts`, see below). The `typecheck` job also
runs on Windows, which doubles as the `@ast-grep/napi` prebuilt gate (install
fails there if the win32 prebuilt is missing).

**server-integration** — the `*.it.test.ts` files. Each starts a real Postgres
(pgvector) via testcontainers, builds the Fastify app, migrates + seeds, and
drives routes end-to-end: reviews + run lifecycle (incl. grounding), agents CRUD,
repo-intel symbol clamping, pulls comments, settings models, the intent layer
(`intent.it.test.ts`: seeded PR fresh with 0 LLM calls, recompute on body/head
change, cache hit, forced regenerate, cross-workspace 404, `no_model_key`
missing/stale) and Smart Diff (`smart-diff.it.test.ts`: seeded PR groups and
finding lines, workspace 404, latest-review rule, seed refresh from the old demo
state, idempotency) and Blast radius (`blast.it.test.ts`: callers linked by the
real SQL, per-symbol cap, partial and missing index, workspace 404) and the onboarding
tour (`onboarding.it.test.ts`: real index rows, a temporary clone, a mock model, the real
OpenRouter provider against a local HTTP server) and the PR Brief (`brief.it.test.ts`: routes,
workspace 404, one call for parallel requests, failure reasons, missing data, the log record) and agent
performance (`agent-performance.it.test.ts`: both routes give the same numbers, workspace scoping, 422
cases, reading changes nothing), multi-agent review (`multi-agent.it.test.ts`,
`multi-agent-launch.it.test.ts`) and Export to CI (`ci-export.it.test.ts`, `ci-runs.it.test.ts`,
GitHub mocked). The product evals add `eval-cases.it.test.ts`, `eval-lifecycle.it.test.ts`,
`eval-routes.it.test.ts`, `eval-views.it.test.ts` and `eval-seed.it.test.ts`. They self-skip when Docker is unavailable. `intent.it.test.ts`
and `reviews.it.test.ts` pass an empty `MockSecretsProvider` and a
`MockGitHubClient`, because review-run pre-work derives the intent and would
otherwise reach the real `~/.devdigest/secrets.json`, GitHub and OpenRouter.

**reviewer-core** — the pure engine: `toReview` selection, prompt construction,
and a `run` with a stubbed model → grounded findings. No DB / GitHub / FS.

**agent-runner** — the reviewer for GitHub Actions: manifest validation, diff
parsing, the gate and exit code, what is posted and what is not, the check of an edited
workflow, the built bundle (`test/bundle.test.ts`) and the files the studio exports, read
back by the runner (`test/export-contract.test.ts`). GitHub and the model are stubs. CI
builds the ncc bundle before the tests.

**mcp** — config, output shaping and sanitising, API error mapping, the five
tools over the SDK's in-memory transport (incl. blast radius statuses and
strict inputs), the run wait loop with its cost guards, and a stdio test
that starts the real process with the command from `.mcp.json`. The API is a
fake (in-process or on loopback): no DB, GitHub, LLM or keys.

**evals** — `pnpm test` is hermetic: the sandbox of a run, results without an answer, code checks with good and bad
samples, the judge's quotes, versions and series, the 2-of-3 vote, the selection of evals in CI, and the gate before
`git push` in a temporary repository. The model evals (`*.eval.ts`) are a separate thing: they need the Claude Code
subscription or an OpenRouter key and never run in `pnpm test`. See `evals/README.md`.

**e2e web** — see `e2e/README.md`. Deterministic agent-browser flows over the
main journeys (boot → PR list → PR detail; agents) against a real seeded stack.
No `chat`, no model key.

## Two kinds of evals

| | Product evals (SPEC-11) | Harness evals (SPEC-10) |
|---|---|---|
| What is measured | the reviewer agents a DevDigest user configures | this repository's own skills, subagents and instructions |
| Where | `server/src/modules/{evals,eval-views}`, `/eval` in the app | [`evals/`](evals/README.md), `evals.yml` |
| Judge | code only | code checks and a model judge |

## Eval pipeline check (`verify:l06`)

`cd server && pnpm verify:l06` runs `test/eval-*.test.ts` (without the `*.it.test.ts` files) through
`vitest.l06.config.ts`. It needs no Docker, no network and no model: `test/helpers/no-network.ts` fails a
test that tries to connect. It covers scoring, the run snapshot and executor (limits, cancel, run
states), the dataset version, the case rules, the views (delta, banner, comparison), the curated set
and its lack of real secrets, equality of `contracts/eval-ci.ts` and `contracts/knowledge.ts` in both
`vendor/shared` copies, and that [the spec](specs/SPEC-11-eval-pipeline.md) exists.

Whether a prompt change shows in the metrics is a paid, manual measurement, not a test: see
"Measurement" for SPEC-11 in [`docs/retros/ledger.md`](docs/retros/ledger.md), with screenshots of the
[comparison](docs/hw6/eval-comparison.png) and the [agent page](docs/hw6/eval-agent-page.png).

## Running locally

```sh
# per package
cd client        && pnpm test           # + pnpm typecheck
cd reviewer-core && npm test
cd agent-runner  && npm test            # + npm run typecheck, npm run build
cd mcp           && npm test            # + npm run typecheck
cd evals         && pnpm test           # + pnpm typecheck, pnpm eval:quality

# server — the unit/integration split (see note below)
cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'   # unit, no Docker
cd server && pnpm exec vitest run .it.test                      # integration, needs Docker
cd server && pnpm test                                          # both
cd server && pnpm verify:l06                                    # eval pipeline only

# browser e2e (needs the full stack + agent-browser CLI)
./scripts/dev.sh
npm i -g agent-browser && agent-browser install
cd e2e && npm install && npm test
```

### Gate before git push

An agent in Claude Code cannot push while the unit tests of the packages it changed fail: `.agents/hooks/pre-push-gate.sh`
runs them (no Docker, no model, at most 120 seconds). Details and an example: `evals/README.md`.

## Conventions

- **Integration tests end in `*.it.test.ts`.** The unit lane excludes that glob
  (`vitest run --exclude '**/*.it.test.ts'`); the integration lane selects only
  it (`vitest run .it.test`). A DB-backed test that imports `test/helpers/pg.ts`
  must use the `.it.test.ts` suffix.
- **`server/package.json` is `skip-worktree`** (a local variant diverges from the
  committed file). CI therefore invokes the split with
  `pnpm exec vitest run …` rather than relying on committed `test:unit` /
  `test:integration` scripts.
- **Hermetic by default.** Reach for `src/adapters/mocks.ts` (MockLLMProvider,
  MockGitClient) rather than real network/keys.
- **E2E specs are deterministic batch JSON** (`e2e/specs/*.flow.json`) using
  only `--url` / `--text` / `find` locators — never the AI `chat` command.
- **CI is path-filtered per package.** Cross-package source aliases are encoded
  in each workflow's `paths:` (e.g. `reviewer-core/**` triggers `server-unit`
  because the server type-checks against `../reviewer-core/src`).
- **`server/clones/**` is runtime data** (git-ignored) and never collected by
  any suite.
