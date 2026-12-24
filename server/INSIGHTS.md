# server — Insights

Append-only: add entries, never rewrite; correct with a new dated entry.
Entry format: `- YYYY-MM-DD — <insight> (<file:line>)`. Written via /engineering-insights.

## What Works
- 2026-12-08 — Store the evidence snippet as the REAL file lines located by `locateSnippet` (whitespace-collapsed, blank-line-insensitive match), not the model's copy: the match tolerates re-indented snippets and yields the start/end lines used for the GitHub link, so the model never has to produce line numbers (src/modules/conventions/helpers.ts:55)

## What Doesn't Work
- 2026-12-10 — Assuming an IT that runs reviews is hermetic: since M3 the run pre-work derives the PR intent, and the container reads `~/.devdigest/secrets.json`, so with real keys `reviews.it` called real GitHub (issue `#471` on a fake repo) and OpenRouter and timed out at 10 s. Any IT that starts a review on its own PR must override `secrets: new MockSecretsProvider()` + `github: new MockGitHubClient()` (test/reviews.it.test.ts)
- 2026-11-22 — Treating `tokens × OpenRouter list price` as the real run cost: on `deepseek/deepseek-v4-flash` (2,867→277 tok) OpenRouter billed $0.0000498 vs a list-price estimate of $0.00031 (~6× high; the static `pricing.ts` table is ~10× high). Use the billed `usage.cost` when present and mark anything else `cost_estimated` / show it as an upper bound (src/platform/price-book.ts:34)
- 2026-12-10 — Changing demo data inside `seed.ts`'s `if (!pr)` block: existing dev DBs already have PR #482, so the change never reaches them and the UI looks broken. Put demo rows that may evolve in the pure `seed-demo-pr.ts` and refresh them OUTSIDE `if (!pr)` (diff stored rows, rewrite only on change; add missing findings by title) — then `pnpm db:seed` upgrades in place (src/db/seed.ts:163)
- 2026-12-11 — A fresh `AbortSignal.timeout(timeoutMs)` per redirect hop is not a timeout: with 3 redirects the "10 s" fetch could take ~40 s, `dns.lookup` (takes no signal) had none, and intent links resolved one after another (up to 8 × 10 s). Create ONE signal per fetch (joined with a caller `signal` via `AbortSignal.any`), race `dns.lookup` against it, and give a batch of fetches one outer deadline with `Promise.allSettled` (src/platform/safe-fetch.ts:177, src/modules/intent/source-resolver.ts:256)
- 2026-12-24 — Keeping only `job.id` from `JobRunner.enqueue`: `done` rejects when the job fails, and without a handler Node ends the API process. `enqueue` now attaches a logging catch; keep it when changing the runner (src/platform/jobs.ts)

## Codebase Patterns
- 2026-11-22 — Any field added to `RunStats` must be `.nullish()`, not required: `run_traces.trace` is one jsonb document per run, so traces written before the field existed lack it and the drawer would fail to parse them (src/vendor/shared/contracts/trace.ts:61)
- 2026-11-22 — PR-list `findings_summary` + `score` = latest `review` per (PR, agent) with `orderBy(desc(createdAt), desc(id))` (id breaks timestamp ties — seed/batch inserts share `now()`), dismissed excluded, score via reviewer-core `scoreFromFindings`; the client popover (`client/src/components/findings/summary.ts`) mirrors this rule (src/modules/pulls/routes.ts:136)
- 2026-12-08 — Conventions re-scan dedupe must also match on evidence location (same file + overlapping lines), not only the normalized rule: once the user edits an accepted rule, the model re-proposes its original wording and a text-only dedupe brings it back as a pending duplicate (src/modules/conventions/helpers.ts:163)
- 2026-12-08 — Supersedes 2026-12-08 (conventions re-scan dedupe by evidence location): that dedupe was dropped — every scan now deletes ALL candidates of the repo, accepted ones included, and inserts the new list (`replaceAll`), so there is nothing to dedupe against; the helpers.ts:163 reference is stale (src/modules/conventions/service.ts:106)
- 2026-12-10 — The latest-review-per-agent rule now lives in THREE places: `pulls/routes.ts` (inline), `smart-diff.domain.ts` `latestReviewIds` (pure, sorts its own input) and client `components/findings/summary.ts`; change all three together, or refactor `pulls/routes.ts` onto `latestReviewIds` (src/modules/smart-diff/smart-diff.domain.ts:38)

## Tool & Library Notes
- 2026-12-10 — `@fastify/rate-limit` is not registered when `NODE_ENV=test`, so per-route `config.rateLimit` caps (e.g. intent regenerate 5/min) can't produce a 429 in vitest; verify them manually against the running stack (src/app.ts)
- 2026-12-10 — A glob like `**/` written inside a `/* … */` comment terminates the comment at `*/` and breaks the file; in JSDoc/block comments spell it `` `**` + `/` `` or use `//` line comments (src/modules/smart-diff/constants.ts)
- 2026-12-24 — GitHub `pulls.listFiles` is read as one page of 100: a larger PR is stored with its first 100 files only, so Smart Diff, blast radius and the `pr_files` diff fallback see a part of it (src/adapters/github/octokit.ts, `getPullRequest`)
- 2026-12-24 — Do not compare PR files through `pr_files` when "nothing found" is an answer the UI shows: it holds the first 100 paths only, and ikachura/dev-digest#3 (329 files) looked like it had no prior PRs. `fetchMergedPulls` takes the current PR's paths from the same GraphQL request and pages all long lists together (src/adapters/github/merged-pulls.ts)

## Recurring Errors & Fixes
- 2026-12-10 — `db/seed.ts` must not import anything that reaches `@devdigest/reviewer-core`: the e2e CI job runs `db:seed` with only server deps installed (reviewer-core's `npm ci` comes later, before the API starts), so a seed → module helpers → reviewer-core import fails with `Cannot find package 'openai'`. Locally it passes because reviewer-core/node_modules exists; keep seed-side helpers in pure `*.domain.ts` files (src/modules/intent/input-hash.domain.ts)
- 2026-12-10 — "OpenRouter structured output failed schema validation" can be output truncation, not a bad schema: with `maxTokens` too low the JSON is cut mid-string (`finish_reason: "length"`) and the reprompt repeats it. The thrown error carries neither the raw text nor finish_reason, so wrap `llm.client.chat.completions.create` in a tsx script to see them; size `maxTokens` for the worst-case list, keep list fields last and uncapped in the model schema (trim in code) (src/modules/intent/constants.ts)
- 2026-11-22 — On Colima, `*.it.test.ts` ran (not skipped) with `DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true`; confirm with `--reporter=verbose` that the tests show ✓ rather than skipped (test/helpers/pg.ts)

## Session Notes
- 2026-12-10 — M3 Intent layer: `modules/intent` (sources parsed in code → cheap `review_intent` model → code gate → `pr_intent` cache keyed by a DB-only `input_hash`), best-effort run pre-work feeding `## PR intent (derived)` + specs, SSRF fence moved to `platform/safe-fetch.ts` (specs/m3-intent-layer.md)
- 2026-11-22 — M1 run cost badge: cost persisted per run + PR sum, estimated-cost flag, `db:backfill-costs` for pre-M1 runs (specs/m1-run-cost-badge.md)
- 2026-12-08 — HW2 Conventions Extractor: `conventions.status` + evidence lines + created_at (migration 0012), one structured call on code-picked samples, evidence gate in code, `convention`/`extracted` skill via `SkillsService.createExtracted` (specs/hw2-conventions-extractor.md)
- 2026-12-10 — HW03 Smart Diff: `modules/smart-diff` (hand-written glob classifier, `ROLE_RULES`/`ROLE_ORDER` in constants for L08 reuse, `GET /pulls/:id/smart-diff` parsed with `SmartDiff`, no LLM), 5-role `SmartDiffRole` in both vendor copies, demo PR #482 with 9 patched files + refresh outside `if (!pr)` (specs/hw03-smart-diff.md)
- 2026-12-11 — M3 self-review follow-ups (ikachura/dev-digest#7): model + key resolved before any intent source (no key → zero outbound calls), concurrent link resolve under a 20 s deadline, safe-fetch single deadline + body cancel (specs/m3-intent-layer.md)
- 2026-12-24 — HW04 Blast Radius: `modules/blast` (pure mapper over the repo-intel index, `GET /pulls/:id/blast`) (specs/hw04-blast-radius.md)

## Open Questions
