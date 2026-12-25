# repo-intel — Insights

Append-only: add entries, never rewrite; correct with a new dated entry.
Entry format: `- YYYY-MM-DD — <insight> (<file:line>)`. Written via /engineering-insights.

## What Works

## What Doesn't Work
- 2026-12-24 — Trusting `degraded: false` as "the map is complete": a `partial` index used to be served without any flag, and the caller cap cut the whole PR to 20 instead of 20 per symbol (404 resolved rows became 20). Read `reason` and `symbolStats.callersTotal`, never the array length (service.ts, `persistentBlast`)
- 2026-12-24 — Overlapping full index runs of one repo: each deletes the other's rows while one stamps `full`, leaving an empty index that a same-SHA resync would only touch. Start every run through `runExclusive` and downgrade the state with `markIndexIncomplete` before `deleteAllForRepo` (service.ts, pipeline/full.ts)
- 2026-12-25 — Running git in a clone folder whose `.git` is missing or broken (no HEAD, `objects` or `refs`): git silently uses the repository AROUND it, which for `server/clones/` is dev-digest itself, so a sync would `reset --hard` the developer's own checkout. Check with `readCloneHead` before any git call; an existing `.git` folder is not enough (service.ts, `readCloneHead`)

## Codebase Patterns
- 2026-12-24 — Line numbers in the index belong to `lastIndexedSha` of the default branch, not to a PR head: GitHub links built from index data must use that SHA (service.ts, `persistentBlast`)
- 2026-12-24 — `updated_at` of `repo_index_state` is the "run finished" signal the web UI waits for: intermediate state writes must not move it (repository.ts, `markIndexIncomplete`)
- 2026-12-25 — `repos.default_branch` is never filled from GitHub (always `main`): take the branch from the clone's `.git/HEAD`, or a `master`/`trunk` repository can never sync (service.ts, `branchOf`)

## Tool & Library Notes
- 2026-12-24 — `file_facts` come from a per-line regex: client calls such as `api.get('/x')` look like endpoints, a route whose path is on the next line is missed, and test files contribute fixtures. Filter before showing them (../blast/blast.domain.ts, `cleanFacts`)

## Recurring Errors & Fixes

## Session Notes
- 2026-12-24 — HW04 Blast Radius: per-symbol cap, `indexOnly`, truthful reasons, exclusive index runs, repairable rebuild (specs/hw04-blast-radius.md)

## Open Questions
