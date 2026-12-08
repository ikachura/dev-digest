# server — Insights

Append-only: add entries, never rewrite; correct with a new dated entry.
Entry format: `- YYYY-MM-DD — <insight> (<file:line>)`. Written via /engineering-insights.

## What Works
- 2026-12-08 — Store the evidence snippet as the REAL file lines located by `locateSnippet` (whitespace-collapsed, blank-line-insensitive match), not the model's copy: the match tolerates re-indented snippets and yields the start/end lines used for the GitHub link, so the model never has to produce line numbers (src/modules/conventions/helpers.ts:55)

## What Doesn't Work
- 2026-11-22 — Treating `tokens × OpenRouter list price` as the real run cost: on `deepseek/deepseek-v4-flash` (2,867→277 tok) OpenRouter billed $0.0000498 vs a list-price estimate of $0.00031 (~6× high; the static `pricing.ts` table is ~10× high). Use the billed `usage.cost` when present and mark anything else `cost_estimated` / show it as an upper bound (src/platform/price-book.ts:34)

## Codebase Patterns
- 2026-11-22 — Any field added to `RunStats` must be `.nullish()`, not required: `run_traces.trace` is one jsonb document per run, so traces written before the field existed lack it and the drawer would fail to parse them (src/vendor/shared/contracts/trace.ts:61)
- 2026-11-22 — PR-list `findings_summary` + `score` = latest `review` per (PR, agent) with `orderBy(desc(createdAt), desc(id))` (id breaks timestamp ties — seed/batch inserts share `now()`), dismissed excluded, score via reviewer-core `scoreFromFindings`; the client popover (`client/src/components/findings/summary.ts`) mirrors this rule (src/modules/pulls/routes.ts:136)
- 2026-12-08 — Conventions re-scan dedupe must also match on evidence location (same file + overlapping lines), not only the normalized rule: once the user edits an accepted rule, the model re-proposes its original wording and a text-only dedupe brings it back as a pending duplicate (src/modules/conventions/helpers.ts:163)
- 2026-12-08 — Supersedes 2026-12-08 (conventions re-scan dedupe by evidence location): that dedupe was dropped — every scan now deletes ALL candidates of the repo, accepted ones included, and inserts the new list (`replaceAll`), so there is nothing to dedupe against; the helpers.ts:163 reference is stale (src/modules/conventions/service.ts:106)

## Tool & Library Notes

## Recurring Errors & Fixes
- 2026-11-22 — On Colima, `*.it.test.ts` ran (not skipped) with `DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true`; confirm with `--reporter=verbose` that the tests show ✓ rather than skipped (test/helpers/pg.ts)

## Session Notes
- 2026-11-22 — M1 run cost badge: cost persisted per run + PR sum, estimated-cost flag, `db:backfill-costs` for pre-M1 runs (specs/m1-run-cost-badge.md)
- 2026-12-08 — HW2 Conventions Extractor: `conventions.status` + evidence lines + created_at (migration 0012), one structured call on code-picked samples, evidence gate in code, `convention`/`extracted` skill via `SkillsService.createExtracted` (specs/hw2-conventions-extractor.md)

## Open Questions
