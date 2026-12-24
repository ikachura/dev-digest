# HW04 Blast Radius (M4)

Status: implemented, reviewed and documented (branch `hw04`). Checked live in the browser (all states, rebuild) and in
headless Claude Code. "Prior PRs touching these files" was added on 2026-12-24 after that review and went through
its own self-review. The PR, CI and the demo video are pending.

## Goal

Answer "what else can this diff affect?" on the PR page and in Claude Code, with the same data: a read-only
`GET /pulls/:id/blast` groups the ready `repo-intel` index into the `BlastRadius` contract; a card on the PR
Overview tab shows it (tree + graph); the `get_blast_radius` MCP tool calls the same route. No model call, no
clone parsing, no migration, no new dependency.

## Scope

**In**
- P1 + P2 of the course task.
- P3: collapsible tree, Tree/Graph toggle, separate crons, rank order, rebuild button, all strings in `blast.json`.
- P3, added 2026-12-24 after the mentor's example video: "Prior PRs touching these files" (D8b, D20–D22).
- Two MCP follow-ups from ikachura/dev-digest#9: failed latest run in `get_findings`, strict tool inputs.

**Out**
- LLM text summary, transitive impact (depth 2), analysis of the PR head,
  new e2e flow, extractor or indexer changes, DB schema.

## Decisions

| # | Decision | Basis |
|---|---|---|
| D1 | `MAX_CALLERS_PER_SYMBOL` applies per `viaSymbol` (it used to cut the whole PR to 20: on PR #5 of the fork 404 resolved rows became 20). The facade also returns the uncapped total and **all** caller files per symbol, so endpoint/cron counts stay complete when callers are cut. | `repo-intel/service.ts`, `constants.ts:29` |
| D2 | A `partial` index returns data + `degraded: true, reason: 'index_partial'`. Without a usable index the reason is `flag_off`, else the state's `degradedReason` (`index_failed` default), else `no_data`. | `repo-intel/repository.ts` |
| D3 | Facade option `{ indexOnly: true }`, always passed by blast. Without an index the facade otherwise re-reads the whole clone once **per symbol** (`adapters/codeindex/ripgrep.ts:113`), which breaks "no re-parsing" and gives lines with no known SHA. With the option it returns an empty degraded result. The old fallback stays for other callers. | code |
| D4 | GitHub links use `indexed_sha` (`lastIndexedSha`, from the same state row as the data): the lines belong to that commit of the default branch, not to the PR head. Empty SHA → `null` → plain text, no link. UI and MCP say so. | `pipeline/full.ts` |
| D5 | The contract is extended only with `.nullish()` fields, in both vendor copies. | convention |
| D6 | Attribution is **direct callers only** (depth 1). `file_facts` belong to caller files; a second hop would be a new graph computation, and the course asks to show ready data. `BFS_DEPTH` is used by other repo-intel reads, not by blast. | code |
| D7 | The mapper drops facts of test files, endpoints containing `${`, and endpoints not shaped `METHOD /path`. Test callers stay but sort last inside a symbol. | `adapters/codeindex/extract.ts:182` |
| D8 | "Prior PRs" is out: local data covers only PRs opened in DevDigest and has no `merged_at`, so a count would mislead. Known gap. | code |
| D8b | Supersedes D8: prior PRs are read from GitHub, so the missing local data no longer matters. | mentor's video, P3 |
| D9 | Groups are keyed by bare name: the same name in two changed files gives one group (the UI lists both files). A caller is dropped as "itself" only when the symbol is declared in exactly one changed file and that file is the caller. | code |
| D10 | Symbol names can be `constructor` or `__proto__`: per-symbol data is an **array**, read through a `Map`, never a plain object keyed by name. | code |
| D11 | Caller rows are sorted by file, then line **before** the `(file, enclosing, symbol)` dedupe: the SQL has no `ORDER BY`, so the shown line could change between requests. Final order: rank desc, file, line. | code |
| D12 | `downstream` holds only symbols with ≥ 1 caller. Order: max caller rank desc, endpoint count desc, `callers_total` desc, name. Symbols without callers are derived from `changed_symbols`. | choice |
| D13 | `totals.callers` = sum of `callers_total`. `endpoints` / `crons` are distinct across the PR. `totals: null` = impact unknown (no index, no files), never zeros. | choice |
| D14 | No changed files → distinct state (`changed_files: 0`, `degraded: false`), the facade is not called. `pr_files` are rewritten by `GET /pulls/:id` without a transaction, so the client enables the query only after the PR detail is loaded and not fetching; MCP calls `GET /pulls/:id` first. | `pulls/routes.ts:245` |
| D15 | Rebuild button: `resyncRepo` runs a **full** index when the stored status is not `full`. An unchanged SHA used to only touch `updated_at`, so the button could never repair a partial index. Only in `resyncRepo` (manual), not in `runIncremental` (background). | `incremental.ts:97` |
| D16 | The rebuild button is hidden when the repo has no clone (`Repo.clone_path === null`), and for `flag_off` / `repo_too_large`. | code |
| D17 | Large maps, tree: 8 symbols shown, the first 3 expanded, "show more" adds 20, 5 callers per symbol before "show all". Graph: top 3 symbols × 6 callers by default; with more than 3 symbols a select draws one symbol with all returned callers. | choice |
| D18 | No changes to `simple-git.ts`, migrations, `INJECTION_GUARD`, or Host/loopback code. No package install. No commits by agents. | rules |
| D19 | `get_findings` surfaces the newest ended run if it is `failed`/`cancelled` and newer than the shown review (or no review exists). | #9 follow-up |
| D20 | Own route `GET /pulls/:id/history` → `PrHistory`; `/blast` stays index-only and fast. One GraphQL request returns the 50 most recently opened merged PRs with their paths (REST would need one request per PR); longer file lists are read in up to 5 extra rounds, each one request for all of them. The paths of the current PR come from the same request: `pr_files` holds only its first 100, which made PR #3 of the fork (329 files) look like it had no prior PRs. | GitHub API |
| D21 | "Prior" = merged before this PR was merged or closed; while it is open, any merged PR. Overlap is by exact path (renames are not followed). `truncated` tells the UI that matches may be missing. | choice |
| D22 | No token or a GitHub failure → 200 with `unavailable`, shown as text in the block: a 5xx would raise a global error toast on every seeded demo PR. Not added to the MCP tool: the task asks it to return the map. | `client/src/lib/providers.tsx` |

## Design

**Data** — no schema change. Reads `pull_requests`, `pr_files`, `repo_index_state`, `symbols`, `references`,
`file_rank`, `file_facts`.

### Contracts (`contracts/brief.ts`, both copies, byte-identical)

```ts
export const BlastIndexReason = z.enum(['flag_off', 'index_failed', 'index_partial', 'repo_too_large', 'no_data']);
export const BlastFileFacts = z.object({ file: z.string(), endpoints: z.array(z.string()), crons: z.array(z.string()) });
export const BlastTotals = z.object({
  symbols: z.number().int(), callers: z.number().int(), endpoints: z.number().int(), crons: z.number().int(),
});
// DownstreamImpact  + callers_total: z.number().int().nullish()     // before the per-symbol cap
// BlastRadius       + changed_files: z.number().int().nullish()
//                   + totals: BlastTotals.nullish()                 // null = impact unknown
//                   + file_facts: z.array(BlastFileFacts).nullish() // cleaned facts of caller files (graph edges)
//                   + degraded: z.boolean().nullish()
//                   + reason: BlastIndexReason.nullish()
//                   + indexed_sha: z.string().nullish()
```

Export the inferred types too. The route always sets every new field.

```ts
export const PrHistoryUnavailable = z.enum(['no_token', 'github_error']);
// PrHistory         + checked: z.number().int().nullish()         // earlier merged PRs really compared
//                   + truncated: z.boolean().nullish()            // older PRs or some paths were not read
//                   + unavailable: PrHistoryUnavailable.nullish() // history is unknown, not empty
```

Port (`shared/adapters.ts`): `GitHubClient.listMergedPulls(repo, { relativeTo, limit })` → `MergedPulls`.

### Facade (`repo-intel/types.ts`)

```ts
export interface BlastSymbolStats { viaSymbol: string; callersTotal: number; callerFiles: string[] }
// BlastResult + symbolStats?: BlastSymbolStats[]; indexedSha?: string
getBlastRadius(repoId: string, changedFiles: string[], opts?: { indexOnly?: boolean }): Promise<BlastResult>;
```

### API

`GET /pulls/:id/blast` → 200 `BlastRadius`; 404 unknown or foreign PR; 422 bad uuid. One info log line per request.

```json
{
  "changed_symbols": [
    { "name": "rateLimit", "file": "src/middleware/ratelimit.ts", "kind": "function" },
    { "name": "buildKey", "file": "src/middleware/ratelimit.ts", "kind": "function" },
    { "name": "RateLimitOptions", "file": "src/middleware/ratelimit.ts", "kind": "interface" }
  ],
  "downstream": [
    {
      "symbol": "rateLimit",
      "callers": [
        { "name": "publicRouter", "file": "src/api/public/index.ts", "line": 23 },
        { "name": "usersRouter", "file": "src/api/users.ts", "line": 14 },
        { "name": "ratelimit.test.ts", "file": "src/middleware/ratelimit.test.ts", "line": 9 }
      ],
      "callers_total": 3,
      "endpoints_affected": ["GET /public/status", "GET /users"],
      "crons_affected": []
    },
    {
      "symbol": "buildKey",
      "callers": [{ "name": "cleanup", "file": "src/jobs/cleanup.ts", "line": 31 }],
      "callers_total": 1,
      "endpoints_affected": [],
      "crons_affected": ["0 3 * * *"]
    }
  ],
  "summary": "3 symbols changed, 4 callers, 2 endpoints, 1 cron.",
  "changed_files": 4,
  "totals": { "symbols": 3, "callers": 4, "endpoints": 2, "crons": 1 },
  "file_facts": [
    { "file": "src/api/public/index.ts", "endpoints": ["GET /public/status"], "crons": [] },
    { "file": "src/api/users.ts", "endpoints": ["GET /users"], "crons": [] },
    { "file": "src/jobs/cleanup.ts", "endpoints": [], "crons": ["0 3 * * *"] }
  ],
  "degraded": false,
  "reason": null,
  "indexed_sha": "720e62c0000000000000000000000000000000aa"
}
```

| Case | Differences |
|---|---|
| No files | `changed_files: 0`, empty arrays, `totals: null`, `degraded: false`, `reason: null`, `indexed_sha: null`, summary `No changed files are stored for this pull request.` |
| No index | empty arrays, `totals: null`, `degraded: true`, `reason`, `indexed_sha: null`, summary `Impact is unknown: the repository index is not available.` |
| Partial | normal data + `degraded: true`, `reason: "index_partial"`, summary ends with ` The index is incomplete, so callers may be missing.` |

**`GET /pulls/:id/history` → `PrHistory`** (D20–D22): merged PRs that touched the same files, newest merge first.

| Case | Response |
|---|---|
| Matches or none | `history`, `checked`, `truncated`, `unavailable: null` |
| Older PRs, a page or a file list not read | the same with `truncated: true`; `checked: 0` then means unknown |
| No GitHub token | 200, `history: []`, `unavailable: 'no_token'` |
| GitHub error or 30 s deadline | 200, `history: []`, `unavailable: 'github_error'`, warning in the log |
| Unknown or foreign PR / bad uuid | 404 / 422, no GitHub request |

### UI

**Prior PRs** (`PriorPulls`, bottom of the card, own request, shown in every state of the map): loading · no token ·
could not read + Retry · none · none among those compared · unknown (nothing earlier in the window) · collapsed row
with the count → number (GitHub link), title, author, merge date, shared files; 5 rows, then "Show all". A failed
answer is asked again on the next visit and never replaces a loaded list.


Overview: a grid `repeat(auto-fit, minmax(min(420px, 100%), 1fr))`, `alignItems: start`, children `minWidth: 0`,
with Intent and Blast radius; the description below, full width.

- Header: icon `Workflow` (as in the design), title. Stat row with the Tree/Graph toggle at the right.
- Tree: symbol row = button with chevron, `Code` icon, `rateLimit()` (parentheses only for `function`/`method`),
  "4 callers" at right. Expanded: indented callers with a left tree line, then blue endpoint chips (`Globe`), amber
  cron chips (`Clock`).
- Graph: hand-written SVG, columns symbol → caller name → endpoints/crons, curved edges, legend, `overflow-x: auto`.

| State | Condition (check in this order) | Shown |
|---|---|---|
| Loading | `query.isPending` | skeleton + `loading` (`role="status"`) |
| Error | `!data` after an error | `loadError` + Retry. A failed background refetch keeps the old map |
| No files | `changed_files === 0` | `noFiles`. No stats, no badge |
| No index | `degraded && totals == null` | badge `badge.noIndex` + `reason.*` + Rebuild button, or `noClone`. No stats |
| No symbols | `changed_symbols` empty | stats + `noSymbols` + basis line (+ badge if partial) |
| No callers | `downstream` empty | stats + `noDownstream` + list of symbols + basis line (+ badge) |
| Incomplete with data | `degraded` and `totals` present | badge `badge.incomplete` + `reason.index_partial` as visible text + Rebuild button + full map |
| Map | otherwise | stats, toggle, tree or graph, basis line |

`client/messages/en/blast.json` (replaces the file; existing keys are kept; the `prior` group was added
later and is not repeated here):

```json
{
  "title": "Blast radius",
  "loading": "Reading the impact map…",
  "loadError": "Could not load the blast radius.",
  "retry": "Retry",
  "statsLabel": "Blast radius summary",
  "stat": {
    "symbols": "{count, plural, one {symbol} other {symbols}}",
    "callers": "{count, plural, one {caller} other {callers}}",
    "endpoints": "{count, plural, one {endpoint} other {endpoints}}",
    "crons": "{count, plural, one {cron} other {crons}}"
  },
  "view": { "label": "Map view", "tree": "Tree", "graph": "Graph" },
  "callerCount": "{count, plural, one {# caller} other {# callers}}",
  "declaredIn": "Declared in {files}",
  "openOnGitHub": "Open {location} on GitHub",
  "endpointsLabel": "Affected endpoints",
  "cronsLabel": "Affected crons and jobs",
  "noDownstream": "{count, plural, one {# changed symbol, no callers found.} other {# changed symbols, no callers found.}}",
  "noSymbols": "No indexed symbols in the changed files. Docs, config and code that exists only in this pull request are not in the index.",
  "noFiles": "No changed files are stored for this pull request yet. Reload the page, or check the GitHub token in Settings.",
  "withoutCallers": "{count, plural, one {# symbol without callers} other {# symbols without callers}}",
  "showAllCallers": "Show all {count} callers",
  "showFewerCallers": "Show fewer callers",
  "callersCapped": "Showing the top {shown} of {total} callers.",
  "showMoreSymbols": "{count, plural, one {Show # more symbol} other {Show # more symbols}}",
  "basis": "Direct callers on the default branch at {sha}. Code that exists only in this pull request is not included.",
  "basisNoSha": "Direct callers on the default branch. The indexed commit is unknown, so lines are not linked.",
  "badge": { "incomplete": "Index incomplete", "noIndex": "No index" },
  "reason": {
    "index_partial": "Some files were skipped or not linked, so callers may be missing.",
    "no_data": "This repository is not indexed, so the impact is unknown.",
    "index_failed": "The last indexing run failed, so the impact is unknown.",
    "flag_off": "Indexing is turned off on the server (REPO_INTEL_ENABLED), so the impact is unknown.",
    "repo_too_large": "The repository is too large to index, so the impact is unknown."
  },
  "noClone": "There is no local copy of this repository, so it cannot be indexed.",
  "resync": {
    "action": "Rebuild index",
    "running": "Rebuilding…",
    "failed": "Could not start the rebuild.",
    "timeout": "No result yet. The rebuild may have failed; check the API log.",
    "stillIncomplete": "Rebuild finished, but the index is still incomplete."
  },
  "graph": {
    "empty": "No downstream callers to graph.",
    "ariaLabel": "Blast radius graph",
    "select": "Symbol",
    "topSymbols": "Top {count} symbols",
    "partial": "Not everything is drawn. The tree has the full list.",
    "legend": { "symbol": "Changed symbol", "caller": "Caller", "endpoint": "Endpoint", "cron": "Cron or job" }
  }
}
```

### MCP

`get_blast_radius { repo, pr, limit = 10 (1–50 symbols) }`. Flow: `withPr` → `api.getPull` (refreshes the files) →
`api.getBlastRadius`.

Description: `Get the blast radius (impact) of a pull request: changed symbols, their direct callers as file:line, affected HTTP endpoints and crons. Use before reviewing or merging to see what else a change can break. Free: reads a ready index.`
Annotations: `readOnlyHint: true, openWorldHint: true` (the PR detail read contacts GitHub, like `get_findings`).

```json
{
  "status": "ready",
  "pr": "acme/payments-api#482",
  "summary": "3 symbols changed, 4 callers, 2 endpoints, 1 cron.",
  "totals": { "symbols": 3, "callers": 4, "endpoints": 2, "crons": 1 },
  "indexed_sha": "720e62c0000000000000000000000000000000aa",
  "note": "Direct callers on the default branch at indexed_sha, not on the PR head. Static analysis: a missing caller is not proof of no impact.",
  "symbols": [
    {
      "symbol": "rateLimit",
      "files": ["src/middleware/ratelimit.ts"],
      "callers_total": 3,
      "callers": ["src/api/public/index.ts:23 (publicRouter)", "src/api/users.ts:14 (usersRouter)"],
      "endpoints": ["GET /public/status", "GET /users"]
    }
  ],
  "omitted_symbols": 1,
  "without_callers": ["RateLimitOptions"],
  "without_callers_total": 1
}
```

- `status`: `ready` | `partial` (adds `reason`) | `no_index` (adds `reason`) | `no_files`. The last two carry
  `totals: null` and a `message` that says the impact is **unknown**, not absent, and what to do. None is `isError`.
- Caps: 20 callers per symbol (what the route returns), 20 endpoints and 20 crons per symbol (`omitted_endpoints` /
  `omitted_crons` when cut), 20 names in `without_callers`, 24,000 characters in total through `fit` (last symbols
  dropped into `omitted_symbols`). Empty `endpoints` / `crons` are left out. Every string goes through `clean` /
  `location`.

## Implementation notes (2026-12-24)

- Header icon is `Workflow`, as in the design mock (the plan said `Zap`).
- MCP: the client parses `BlastRadius` without `file_facts` (unused there); at most 5 declaring files per symbol, with
  `omitted_files`; a map without indexed symbols also gets a `message` that this is not "no impact"; `no_index` and
  `no_files` carry `message` instead of `summary`. `without_callers_total` counts declarations, like `totals.symbols` and
  the UI, while `without_callers` lists distinct names.
- Rebuild flow after review: one index run per repo at a time; the state row is marked `partial` before the old rows are
  deleted, so an interrupted rebuild stays visible and repairable; a failed background job no longer ends the API process;
  the UI keeps polling in a hidden tab and resumes a running rebuild after a remount.

## Work units

Shared command prefixes (see `AGENTS.local.md`), run from the repo root (`ROOT`):

```bash
ROOT=$(git rev-parse --show-toplevel); NB=~/.nvm/versions/node/v24.22.2/bin
pn() { PATH=$NB:$PATH pnpm_config_verify_deps_before_run=false /opt/homebrew/bin/pnpm "$@"; }
```

Every unit: no installs, no commits, never touch `server/src/adapters/git/simple-git.ts`.

### U1 — Contract, facade fixes, blast module

- **agent:** implementer-backend · **model:** opus · **wave:** 1 · **depends_on:** —
- **owns:** `{server,client}/src/vendor/shared/contracts/brief.ts`; `server/src/modules/repo-intel/{types,service}.ts`;
  `server/src/modules/blast/{routes,service,repository,blast.domain,constants}.ts` [new]; `server/src/modules/index.ts`;
  `server/test/{blast-domain,blast-routes,repo-intel-blast}.test.ts` [new];
  `server/test/{repo-intel-resync,contracts}.test.ts` [edit]
- **reads:** `server/src/modules/smart-diff/*`, `repo-intel/{repository,constants}.ts`,
  `repo-intel/pipeline/{full,incremental}.ts`, `server/test/{smart-diff-routes,repo-intel-facade-degraded}.test.ts`,
  `server/src/platform/container.ts`
- **provides:** the contract, `GET /pulls/:id/blast`, `getBlastRadius(..., { indexOnly })`, `BlastSymbolStats`,
  `buildBlastRadius(changedFiles: number, result: BlastResult): BlastRadius`,
  `BlastRepository.{pullInWorkspace,listFilePaths}`
- **skills:** zod
- **steps:**
  1. Extend `brief.ts` as in "Contracts", identically in both copies.
  2. Facade `getBlastRadius`: read the index state once and pass it to `tryPersistentBlast`. Persistent path: sort
     caller rows by file and line before the dedupe (D11), cap per `viaSymbol` with `MAX_CALLERS_PER_SYMBOL` after the
     rank sort, fill `symbolStats` (uncapped total + all caller files), `indexedSha` (undefined when `''`), and
     `degraded`/`index_partial` for a partial state, also in the "no symbols" early return.
  3. No usable index: compute the reason (D2); with `indexOnly` return the empty result before any codeIndex/clone
     access; otherwise run the old fallback with that reason. Fix the outdated header comment.
  4. `resyncRepo`: after `git.sync`, a stored state that exists and is not `full` goes to `runFullIndex`; otherwise
     `runIncremental` (D15). Do not change `incremental.ts`.
  5. `blast.domain.ts` (pure): group by `viaSymbol` with a `Map`, D9 self-caller rule, fact clean-up (D7; reuse
     `matchesGlob` from `smart-diff/classify.domain.ts` with `TEST_FILE_PATTERNS` in `blast/constants.ts`: test,
     tests, __tests__, e2e folders at any depth, `*.test.*`, `*.spec.*`), attribute endpoints/crons through
     `symbolStats.callerFiles`, order (D12), totals (D13), plural-aware summary, the three special cases.
  6. `repository.ts`: `pullInWorkspace` → `{ id, repoId } | undefined`; `listFilePaths(prId)`. `service.ts`: 404 → no
     files shortcut → `container.repoIntel.getBlastRadius(repoId, paths, { indexOnly: true })` → `buildBlastRadius`.
  7. `routes.ts` like smart-diff: `BlastRadius.parse(...)`, then `req.log.info({ prId, indexedSha, reason, totals },
     'blast radius read from the repo-intel index (no parsing, no LLM)')`. Register `blast` in `modules/index.ts`.
  8. Tests below.
- **done when:**
  - U1.1 both `brief.ts` copies are identical; a legacy `BlastRadius` payload without the new fields still parses
  - U1.2 facade: 25 callers of A and 3 of B → 20 + 3 returned, totals 25 and 3, `callerFiles` uncapped; a symbol named
    `constructor` works; the line is the lowest one whatever the row order
  - U1.3 facade: partial → data + `index_partial`; flag off / no row / failed row → `flag_off` / `no_data` /
    `index_failed`; with `indexOnly` the codeIndex stub is never called
  - U1.4 mapper tests: grouping, same name in two files merged, declaring file dropped (and kept in the two-file case),
    test callers last, noise facts dropped, facts of capped callers still counted, crons separate, order, summary
  - U1.5 route tests: 404, 422, no files (facade not called), no index, happy path passing `BlastRadius.parse`,
    `indexOnly` passed, 0 LLM calls
  - U1.6 resync: partial + unchanged SHA runs the full index; full + unchanged SHA still only touches the row
  - U1.7 onion check has no new violations
- **verify:**
  ```bash
  (cd $ROOT/server && pn typecheck && pn exec vitest run --exclude '**/*.it.test.ts')
  (cd $ROOT/client && pn typecheck)
  (cd $ROOT && $NB/node .agents/skills/onion-architecture/scripts/check-onion.mjs && ./scripts/check-shared-sync.sh)
  ```

### U2 — Blast radius card on the Overview tab

- **agent:** implementer-frontend · **model:** opus · **wave:** 2 · **depends_on:** U1
- **owns:** `client/messages/en/blast.json`; `client/src/lib/hooks/{blast.ts,blast.test.tsx}` [new],
  `client/src/lib/hooks/{index,repo-intel}.ts` [edit]; `client/src/app/repos/[repoId]/pulls/[number]/page.tsx` [edit];
  `.../_components/OverviewTab/{OverviewTab.tsx,styles.ts}` [edit];
  `.../OverviewTab/_components/BlastCard/**` [new]: `BlastCard.tsx`, `index.ts`, `constants.ts`, `helpers.ts`,
  `styles.ts`, `BlastCard.test.tsx`, `helpers.test.ts`, `_components/{BlastTree,BlastGraph,IndexNotice}/**` (each with
  `index.ts`; `BlastGraph/layout.ts` + `layout.test.ts`; `IndexNotice/useIndexRebuild.ts` + `IndexNotice.test.tsx`)
- **reads:** `OverviewTab/_components/IntentCard/**`, `DiffTab/_components/DiffOrderToggle/DiffOrderToggle.tsx`,
  `client/src/lib/{github-urls.ts,repo-context.tsx,hooks/smart-diff.ts}`,
  `client/src/vendor/ui/primitives/{Badge,Button,MonoLink,SectionLabel,Card}.tsx`,
  `client/src/vendor/ui/kit/SelectInput.tsx`, `client/src/vendor/shared/contracts/brief.ts`, `client/INSIGHTS.md`
- **provides:** `blastKeys`, `useBlastRadius(prId, { headSha, ready })`,
  `<BlastCard prId repoId repoFullName headSha filesReady hasClone />`
- **consumes:** `GET /pulls/:id/blast`, `GET /repos/:id/index-state`, `POST /repos/:id/resync`
- **steps** (finish 1–5 before the graph, so P1 is complete first):
  1. Write `blast.json` exactly as above. Hook: keys `{ all: ["blast"], detail: (prId, headSha) => ["blast", prId,
     headSha] }`, `enabled = !!prId && ready`.
  2. `page.tsx`: take `isFetching` from `usePullDetail`; pass `repoId`, `repoFullName`, `headSha`,
     `filesReady = !isFetching` and `hasClone = activeRepo?.clone_path != null` to `OverviewTab`. `OverviewTab`:
     two-card grid, description below.
  3. `helpers.ts`: `blastView(data)` following the state table, `symbolLabel`, `filesOfSymbol`, `symbolsWithoutCallers`,
     visible slices. Type-only imports from `@devdigest/shared` (a runtime barrel import breaks `next dev`).
  4. `BlastCard` + `BlastTree`: stats, tree with `aria-expanded` and the limits of D17, `callersCapped` when
     `callers_total > callers.length`, `MonoLink` with `githubBlobUrl(repoFullName, indexed_sha, file, line)` (plain
     mono text without repo name or SHA), chips, collapsible "without callers" list, basis line with the 7-character SHA.
  5. `IndexNotice`: badge + visible reason; Rebuild button by D16. `useIndexRebuild`: remember `updatedAt` from
     `useRepoIntelStatus`, POST through `useResyncRepoIntel`, poll until `updatedAt` changes, then invalidate
     `blastKeys.all`; if it is still partial show `stillIncomplete`; stop after 150 s with `timeout`. A 202 with
     `degraded: true` counts as failed (extend the mutation's response type).
  6. `BlastGraph`: `layout.ts` is pure and deterministic (groups + `file_facts` → nodes, edges, size, hidden flag). Edge
     caller → endpoint only when `file_facts` links that caller's file. Caller nodes are links; long labels are cut with
     a `<title>`; container `role="group"` + `graph.ariaLabel`; legend; symbol select inside a `<label>` when more than 3
     symbols; `graph.partial` note when something is not drawn.
  7. Toggle like `DiffOrderToggle` (tertiary + `aria-pressed`); hide it when there is no downstream.
  8. Tests with a real QueryClient and stubbed fetch, as in `IntentCard.test.tsx`.
- **done when:**
  - U2.1 every row of the UI state table has a test; the partial state shows badge, reason and map together
  - U2.2 a caller link has href `https://github.com/<repo>/blob/<indexed_sha>/<file>#L<line>` and opens a new tab
  - U2.3 the hook sends no request until ready; a failed background refetch keeps the map
  - U2.4 92 symbols render 8 rows with 3 expanded; "show more" adds 20
  - U2.5 rebuild: success refetches the map; the timeout, failed and still-incomplete texts are tested (fake timers); no
    button without a clone or for `flag_off`
  - U2.6 layout tests: deterministic, no overlapping nodes in a column, shared endpoint drawn once, edges only from facts
  - U2.7 no hardcoded UI text; no button named "Agent runs", "Files changed" or "Original order"
- **verify:** `(cd $ROOT/client && pn typecheck && pn test)`

### U3 — `get_blast_radius` tool, failed-run notice, strict inputs

- **agent:** implementer-backend · **model:** opus · **wave:** 2 · **depends_on:** U1
- **owns:** `mcp/src/{tools,format,api-client}.ts`, `mcp/scripts/token-audit.ts`, `mcp/AGENTS.md`,
  `mcp/test/{tools,format,stdio,api-client}.test.ts`, `mcp/test/helpers/fake-api.ts` [edit]
- **reads:** `mcp/src/{resolve,run-review}.ts`, `mcp/INSIGHTS.md`, `server/src/vendor/shared/contracts/brief.ts`
- **provides:** `ApiClient.getBlastRadius(prId, signal)`, `formatBlastRadius(pr, blast, { limit })`
- **skills:** zod
- **steps:**
  1. api-client: `getBlastRadius` parses with `BlastRadius`. FakeApi: a `blast` field served at `/pulls/:id/blast`.
  2. `format.ts`: replace the stub with `formatBlastRadius` (shape, statuses and caps above) through `fit` / `clean` /
     `location`.
  3. `tools.ts`: register the tool with the new description, `limit` and annotations; call `getPull`, then
     `getBlastRadius` inside `withPr`, so a 404 drops the cached PR id and an unknown PR gives the "gh pr list" error.
  4. Strict inputs: `z.object({...}).strict()` for all five tools (`list_agents`: empty strict object; its handler then
     receives `(args, extra)`). If the SDK rejects the empty one, leave `list_agents` as is and report it.
  5. `get_findings` without `run_id` (after the agent filter): take the newest run that is not running. If it is failed
     or cancelled and newer than the review's run (for a review without a run compare `ran_at` with `created_at`): with a
     review add `last_run { run_id, agent, status, reason }` and a message that the shown review is older than that run;
     without a review return `not_reviewed` + `last_run` and a message to tell the user the reason before starting
     another run, with no advice to use `run_agent_on_pr`. A pending run without a review still returns `running`.
  6. `mcp/AGENTS.md`: replace the stub gotcha with "the tool calls `GET /pulls/:id` first (refreshes files);
     `no_index` / `no_files` mean unknown, never no impact". Add the tool to `token-audit`.
- **done when:**
  - U3.1 the tool returns the documented JSON for ready, partial, no_index and no_files; the last two say "unknown"
  - U3.2 the request log is GET only, `/pulls/:id` before `/pulls/:id/blast`; no POST
  - U3.3 an unknown PR gives the "gh pr list" error; hostile names are sanitised; 50 large symbols stay ≤ 24,000 chars
  - U3.4 an unknown argument key is an error before any request for every tool with arguments; tools/list ≤ 5,000 chars
  - U3.5 failed and cancelled latest runs are surfaced with and without an older review, also with the agent filter; a
    failed run older than the review is not surfaced
- **verify:** `(cd $ROOT/mcp && PATH=$NB:$PATH npm run typecheck && PATH=$NB:$PATH npm test)`

### U4 — Blast integration test on real Postgres

- **agent:** test-writer-backend · **model:** sonnet · **wave:** 2 · **depends_on:** U1
- **owns:** `server/test/blast.it.test.ts` [new]
- **reads:** `server/test/{smart-diff.it.test.ts,helpers/pg.ts}`, `server/src/db/schema/{context,repo-intel}.ts`,
  `server/src/modules/{blast,repo-intel}/*.ts`, `server/INSIGHTS.md`
- **steps:**
  1. Build the app as in `smart-diff.it.test.ts` (mock secrets, git, GitHub). Override codeIndex with a throwing stub.
  2. Insert a repo, PR, `pr_files`, symbols, `file_edges`, references without `decl_file`, `file_rank`, `file_facts` and
     `repo_index_state`; run `RepoIntelRepository.resolveReferences` so the real SQL links the callers.
  3. Write the cases below; prove each new test can fail; report defects instead of fixing production code.
- **done when:**
  - U4.1 two symbols, one with 25 callers: 20 callers returned, `callers_total` 25; the other symbol is not cut
  - U4.2 the declaring file is not its own caller; an endpoint and a cron land on the right symbol
  - U4.3 partial status → data + `index_partial`; no state row → `no_data`, totals null, throwing codeIndex never called
  - U4.4 PR of another workspace → 404; PR without files → `changed_files` 0
- **verify:** `(cd $ROOT/server && <Colima env from server/INSIGHTS.md> pn exec vitest run test/blast.it.test.ts --reporter=verbose)`

### U5 — Documentation

- **agent:** doc-writer · **model:** sonnet · **wave:** 3 · **depends_on:** U1–U4 and fixed review findings
- **owns:** `server/src/modules/blast/README.md` [new], `server/README.md`, `client/README.md`,
  `server/src/modules/repo-intel/README.md`, `mcp/README.md`, `README.md`, `TESTING.md` [edit]
- **steps:**
  1. `blast/README.md`: data flow (small Mermaid), grouping, noise and order rules, response cases, limits (depth 1,
     default branch, bare names, regex facts), known gaps.
  2. API map in `server/README.md`, route map in `client/README.md`, facade changes (per-symbol cap, `symbolStats`,
     `indexOnly`, reasons, resync of a partial index) in `repo-intel/README.md`.
  3. `mcp/README.md`: tool row, status list, `last_run`, strict inputs; remove "Homework: blast radius"; update token
     numbers only if measured.
  4. `README.md`, `TESTING.md` and the suite descriptions: no longer a stub.
- **done when:**
  - U5.1 no "stub" / "not implemented" claim about blast radius in these files
  - U5.2 every route, field and number matches the code

## Waves

| Wave | Units in parallel | Why |
|---|---|---|
| 1 | U1 | Everyone consumes the contract and the route |
| 2 | U2, U3, U4 | Disjoint files, all depend only on U1 |
| — | full checks + manual script, `architecture-reviewer` + `plan-verifier`, fixes | Before docs |
| 3 | U5 | Documents the final behaviour |

## Test plan

- **server unit:** mapper, route, facade blast, resync, contract. **server integration:** `blast.it.test.ts`.
- **client:** card states, helpers, graph layout, hook, rebuild flow.
- **mcp:** tool, formatter, strict inputs, failed-run notice, stdio list.
- **e2e:** no new flow. Flow 02 opens PR #482, which now also shows the "No index" card.

**Manual script (= demo video)** — stack on :3000/:3001
1. ikachura/dev-digest PR #5 → Overview → Blast radius: show the stat row.
2. Expand `ReviewService` (use "show more" if needed): callers in `server/src/app.ts` and
   `server/src/modules/reviews/routes.ts`, endpoints below. Switch to Graph and pick the same symbol.
3. Open both callers and show that they use the class.
4. Click `file:line` → GitHub opens that line at the indexed commit.
5. No callers: PR #3. No symbols: PR #8. No index: acme/payments-api #482.
6. Incomplete index: set the fork's `repo_index_state.status` to `partial` in the dev DB (needs the user's OK).
   Reload → badge, reason and map. "Rebuild index" → full index, the badge disappears (this restores the row).
7. API log: one line "blast radius read from the repo-intel index (no parsing, no LLM)", no indexing job on page load.
8. Claude Code: "show the blast radius of ikachura/dev-digest PR 5" → `totals` and callers match the card.
9. Say: "The map reads the index built when the repository was cloned, so it needs neither a model nor a new parse."

**Prior PRs** — `server/test/pr-history.test.ts` (overlap rule, GraphQL paging and unread lists, the octokit request,
route states), `blast.it.test.ts` (workspace scoping of the PR reference), client `PriorPulls.test.tsx` and
`hooks/blast.test.tsx` (every state, Retry, caching of failures).

## Acceptance criteria

**P1**
- [x] AC1 Overview shows the Blast radius card with symbols, callers, endpoints and crons on top.
- [x] AC2 Under each changed symbol: callers as `file:line`, then dependent endpoints; PR #5 shows ≥ 2 real callers and
  ≥ 1 HTTP endpoint.
- [x] AC3 A click on `file:line` opens exactly that line on GitHub at the indexed commit.
- [x] AC4 Clear, different texts for: no callers, no symbols, no files, no index.
- [x] AC5 An incomplete index shows a separate badge with the reason, together with the data.
- [x] AC6 `get_blast_radius` calls the same route and returns the same numbers and callers.
- [ ] AC7 PR with a description and a demo video (user).

**P2**
- [x] AC8 The response is validated with `BlastRadius`; both contract copies match.
- [x] AC9 The grouping mapper is unit-tested; a declaring file is not its own caller.
- [x] AC10 The caller limit comes from `repo-intel/constants.ts`, per symbol, with an honest total. Depth 2 is
  deliberately not used (D6).
- [x] AC11 `degraded` + `reason` reach the UI and MCP.
- [x] AC12 The log shows an index read; the route never touches the clone or an LLM (tested).
- [x] AC13 MCP: when-to-use in the description, strict arguments, ≤ 24,000 characters, helpful unknown-PR error,
  `readOnlyHint`; tools/list ≤ 5,000.
- [x] AC14 `get_findings` no longer hides a failed or cancelled latest run.
- [ ] AC15 The PR description lists which subagent did what.

**P3**
- [x] AC16 Collapsible tree, Tree/Graph toggle, separate cron chips, order by rank.
- [x] AC17 "Rebuild index" repairs a partial index of an unchanged commit and never appears where it cannot help.
- [x] AC19 "Prior PRs touching these files" lists real earlier PRs from GitHub (PR #5: #4, #3, #2, #1; PR #3: #2, #1) and
  never shows "none" when it could not compare.
- [x] AC18 All strings come from `blast.json`; the cards stack on narrow widths.

## Risks and known gaps

| Risk | Impact | Mitigation |
|---|---|---|
| The map covers the default branch, not an open PR's new code | Read as "no impact" | Basis line, `noSymbols` text, MCP `note` |
| Regex facts: a client call `api.get('/agents')` looks like an endpoint | False endpoint chip | `${` and non-path entries dropped; literal client calls remain, documented |
| Ambiguous references stay unresolved in the index | Missing callers | MCP `note`: static analysis; precision over recall |
| A repo over 5,000 files is cut by the indexer but still marked `full` | No badge | Documented; the indexer is out of scope |
| GitHub returns at most 100 files per page and the adapter reads one page (`adapters/github/octokit.ts`), so for a larger PR only the first 100 changed files are stored | The map covers only those files (PR #5: 100 of 103, PR #3: 100 of 329) | Known gap of the PR import, shared by Smart Diff and reviews; not fixed here |
| Prior PRs look only at the 50 most recently opened merged PRs | Old PRs get few or no matches | `checked` counts real comparisons; the card says "unknown" instead of "none" |
| `git fetch` has no timeout, and index runs of a repo wait for each other | A hung fetch blocks indexing of that repo until the API restarts | Known gap: the fix belongs in the protected `simple-git.ts` (D18) |
| A full rebuild clears rows first and takes up to about 2 minutes | Map briefly empty | Manual action only; the card refetches only after completion |
