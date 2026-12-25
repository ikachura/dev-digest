# `repo-intel` — the codebase indexer

`repo-intel` reads a cloned repository **once on clone** (and incrementally on
fetch, keyed by file content hash) and turns it into queryable facts: symbols,
the import graph, a PageRank-based file importance score, and a compact **repo
map** (the project skeleton). On a review it is only **read** — the index is
already computed, so adding context to a prompt costs no analysis at request time.

This is **starter infrastructure**: it works from day 1 (the **Indexed** badge),
but you don't write it. Later milestones build features _on top_ of its facade —
Blast Radius (L04), Conventions samples (L02), Onboarding reading-path (L05),
the Phantom-API gate (L06) — by calling `repoIntel.*`, not by re-indexing.

## Pipeline

```mermaid
flowchart LR
  CLONE["git clone / fetch"] --> WALK["walk.ts<br/>discover source files"]
  WALK --> AST["ast-grep adapter<br/>symbols + references"]
  AST --> EDGES["import graph<br/>(dependency-cruiser)"]
  EDGES --> RANK["rank.ts<br/>PageRank + git hotness → file rank"]
  RANK --> MAP["repo-map.ts<br/>compact repo skeleton (cached)"]
  AST --> DB[("Postgres<br/>symbols · references · file_edges · file_rank · repo_map_cache")]
  EDGES --> DB
  RANK --> DB
  MAP --> DB
```

Full vs incremental indexing lives in `pipeline/{full,incremental}.ts`; an
unindexed or partially-indexed repo degrades gracefully (the facade does not throw;
see `types.ts` for what each method returns).

## Index runs

- **One run per repo at a time**, across the whole process (`runExclusive` in `service.ts`).
  A request queues behind a run that has started, and joins a run of the same kind (full,
  refresh, resync, sync) that is still waiting.
- **Resync** fetches the clone's branch, then runs a full index if the stored state is not
  `full`, otherwise an incremental one. An incremental pass over an unchanged commit could not
  repair a partial index.
- **A full index marks a `full` state row `partial` before it deletes the old rows**, leaving
  `updated_at` unchanged, so an interrupted run stays visible and repairable.
- **A failed job** is logged and stored in the `jobs` row; it no longer ends up as an unhandled
  rejection (`platform/jobs.ts`).

### Moving the clone

`syncClone(repoId)` moves the clone to the latest commit of its branch and returns
`{ head }`; it rejects when there is no usable clone or the fetch fails. It takes a place in the
same per-repo queue, because it changes files an index run could be reading. The place right behind
it goes to an index run (full when the stored index is not `full` and the commit moved), so no read finds a new clone
next to an old index; the caller does not wait for that run. Project context's
Refresh uses it; Resync moves the clone the same way.

- The branch comes from the clone's `.git/HEAD`, with `repos.default_branch` as the fallback
  (detached HEAD, or a name git could read as an option or a refspec).
- A sync never runs git in a folder without a valid `.git` (`readCloneHead`: `HEAD` holds a ref
  or a commit, `objects` and `refs` are folders). Git would silently use the repository around
  it, and the sync would reset that one. Check with `readCloneHead` before adding a git call
  that writes.

## Facade (`repoIntel.*`)

Everything downstream reads through one facade (`service.ts`) so consumers never
touch the pipeline internals:

- `getRepoMap(repoId)` → the cached repo skeleton (fed into the **review prompt**).
- `getFileRank(repoId, files)` → importance percentile per changed file.
- `getCallerSignatures(repoId, files, limit)` → callers of changed symbols.
- `getBlastRadius(repoId, files, opts?)` → changed symbols, their callers and file facts
  (used by [`modules/blast`](../blast/README.md), see below).
- `getUnresolvedReferences(repoId, …)` → phantom-symbol detection (used by L06).
- `getConventionSamples(repoId, n)` → top-ranked files for convention extraction (L02).
- `getCriticalPaths(repoId)` → import chains from the top-ranked files.
- `getRepoFacts(repoId)` → all files in rank order, file facts, import edges, and `available`: whether
  the last run could produce the facts and the graph (old edges can stay stored after a failed graph).
- `getComments(repoId, paths)` → comments of the given files, parsed from the clone.
- `getSourceFileStats(repoId)` → source files of the clone before the limits of the index; works
  without an index and with indexing off.
- `readStable(repoId, read, opts?)` → runs `read` in a place of its own in the per-repo queue, so no
  index run or sync mixes two commits in it. After `waitMs` (120 s) of waiting it reads anyway. Do not
  call an index run or `syncClone` inside `read`: it would wait for itself.

`getRepoMap` / `getFileRank` / `getCallerSignatures` feed `modules/reviews/run-executor.ts`,
which adds the repo map and a high-blast-radius note to the prompt (toggled by
`REPO_INTEL_ENABLED` globally and a per-agent `repo_intel` flag). `getConventionSamples` is used
by `modules/conventions`, `getBlastRadius` by `modules/blast`, the five methods after it by `modules/onboarding`, `syncClone` by
[`modules/project-context`](../project-context/README.md).

### `getBlastRadius`

A `full` or `partial` index is read from Postgres only:

- Callers are capped at `MAX_CALLERS_PER_SYMBOL` (20) **per changed symbol**, after the rank sort.
- `symbolStats` holds, per symbol with callers, the uncapped `callersTotal` and all `callerFiles`.
- `factsByFile` covers every caller file; `indexedSha` is the indexed commit.
- A partial index returns data with `degraded: true`, `reason: 'index_partial'`.

Without a usable index the result is `degraded`, with `reason` `flag_off` when the flag is off,
otherwise the state's own reason (`index_failed` by default for a degraded or failed row), or
`no_data` when there is no row. With `{ indexOnly: true }` (what blast passes) the result is then
empty and the clone is not read. Without it, the facade searches the clone per symbol, with no
rank and no known commit.

## Routes

- `GET /repos/:id/index-state` — index status (drives the **Indexed** badge).
- `POST /repos/:id/resync` — enqueue a resync (202).
