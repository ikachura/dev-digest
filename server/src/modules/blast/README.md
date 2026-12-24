# `blast` — Blast radius

Answers "what else can this diff affect?" from the ready [`repo-intel`](../repo-intel/README.md)
index. No model call, no clone parsing. The map makes no GitHub request; only the separate
`/history` route does. Design and rationale:
[`specs/hw04-blast-radius.md`](../../../../specs/hw04-blast-radius.md).

`GET /pulls/:id/blast` returns the `BlastRadius` contract (`@devdigest/shared`,
`contracts/brief.ts`). Unknown PR or another workspace's PR → 404, bad uuid → 422.
The web card and the `get_blast_radius` MCP tool both read this route.

## Data flow

```mermaid
flowchart LR
  R["routes.ts<br/>GET /pulls/:id/blast"] -->|"workspace + PR id"| S["service.ts"]
  S -->|"pull and changed paths"| P[("pull_requests · pr_files")]
  S -->|"getBlastRadius, indexOnly"| F["repo-intel facade"]
  F -->|"read"| I[("repo_index_state · symbols · references<br/>file_rank · file_facts")]
  S -->|"BlastResult"| D["blast.domain.ts<br/>buildBlastRadius"]
  D -->|"BlastRadius"| R
```

The route validates the output with `BlastRadius.parse` and logs
`blast radius read from the repo-intel index (no parsing, no LLM)` with `prId`, `indexedSha`,
`reason` and `totals`.

`pr_files` are written by `GET /pulls/:id`, so a caller of this route should load the PR
detail first (the web card and the MCP tool do).

## Prior PRs touching these files

`GET /pulls/:id/history` returns `PrHistory`: pull requests merged before this one was merged or
closed (any merged one while it is open) that changed at least one of the same paths, newest first.

- `adapters/github/merged-pulls.ts` reads the `HISTORY_PULLS` (50) most recently opened merged pull
  requests with their paths in one GraphQL request, plus up to 5 more requests for lists over 100 files.
- The paths of the current pull request come from the same request, not from `pr_files` (first 100 only).
- `checked` counts the earlier merged pull requests that were really compared. `truncated: true` means
  that older pull requests or some paths were not read; with `checked: 0` the answer is unknown, not "none".
- All requests share one 30 s deadline. If a later page fails, the first pages are returned as `truncated`.
- No token or a GitHub failure → 200 with `unavailable: "no_token" | "github_error"` and an empty list.
- Not cached on the server; a request takes a few seconds. The web card keeps it for 5 minutes.

## Grouping, noise and order

- `downstream` has one entry per changed symbol **with at least one caller**. Symbols without
  callers are in `changed_symbols` only.
- Entries are keyed by bare name: the same name in two changed files is one entry.
- The declaring file is not its own caller. With two declaring files the caller is kept.
- The facade returns at most `MAX_CALLERS_PER_SYMBOL` (20, `repo-intel/constants.ts`) callers per
  symbol. `callers_total` is the count before the cap.
- One row per caller file, enclosing symbol and changed symbol, with the first matching line.
- Endpoints and crons come from the facts of **all** caller files, including capped ones.
  Facts of test files (`TEST_FILE_PATTERNS` in `constants.ts`) are dropped; so are endpoints
  containing `${` or not shaped `METHOD /path`. Test callers stay, listed last.
- Callers: non-test first, then file rank, file, line.
- Entries: highest caller rank, then endpoint count, `callers_total`, name.
- `totals.callers` is the sum of `callers_total`; `totals.endpoints` and `totals.crons` are
  distinct across the PR. `file_facts` holds the facts behind the graph edges.

## Response cases

| Case | `totals` | `degraded` / `reason` | Notes |
|---|---|---|---|
| Ready | set | `false` / `null` | `indexed_sha` is the commit the lines belong to (`null` if unknown) |
| Partial index | set | `true` / `index_partial` | Real data, callers may be missing; `summary` says so |
| No usable index | `null` | `true` / `flag_off`, `no_data`, `index_failed` or `repo_too_large` | Empty arrays. Impact is unknown, not zero |
| No stored changed files | `null` | `false` / `null` | `changed_files: 0`; the facade is not called |

## Limits

- **Direct callers only.** No second hop.
- **Default branch at the indexed commit, not the PR head.** Code that exists only in the pull
  request is not in the map.
- **Bare symbol names.** Only references the index resolved to a changed file count; ambiguous
  ones are left out.
- **Regex facts, per file.** Every endpoint and cron found in a caller file is attributed to the
  symbol. A literal client call such as `api.get('/x')` looks like an endpoint. The cron list
  also holds background jobs as `job:<kind>`.

## Known gaps

- Only the first 100 changed files of a pull request are stored (one page from GitHub in
  `adapters/github/octokit.ts`), so a larger PR gets a map of those files only.
- The history window is the 50 most recently opened merged pull requests, so for an old pull request in a
  busy repository few or none of them are earlier. The card says so.
- Index runs of one repository wait for each other, and `git fetch` has no timeout of its own
  (`adapters/git/simple-git.ts`): a fetch that hangs, for example when a VPN drops, blocks later index
  runs of that repository until the API restarts.
- Prior PRs are matched by exact path, so a pull request that changed a file under its old name is missed.
- A repo with more than `MAX_INDEXED_FILES` (5000) source files is cut by the indexer and can
  still be marked `full`, so no "incomplete" badge appears.
