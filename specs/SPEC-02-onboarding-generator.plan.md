# Plan: Onboarding Generator | Spec: SPEC-02 | Mode: single-thread
File: `specs/SPEC-02-onboarding-generator.plan.md`

### Summary
A new server module `onboarding` reads the code index and the local clone, picks every file and command with pure functions, makes at most one model call, and saves the tour in the existing `onboarding` table (no migration). The facade `repoIntel` gets three small additions. The client gets one page with one hook. What and why: [SPEC-02](./SPEC-02-onboarding-generator.md).

### Basis
`specs/SPEC-02-onboarding-generator.md`, `Status: approved`. User answers to Q1–Q3: 2026-12-25; no spec change needed.

### Decisions
| ID | Decision | Mark |
|---|---|---|
| D1 | `GET` returns `generating`. The page asks again every 3 s while it is true and every 10 s otherwise, so a tab that is already open sees the generation and the new tour without a click. A hidden tab does not ask; it catches up on focus. After a failed read it waits 60 s, because each failure raises a toast (added during U3). The intervals are assumptions; U2.8 notes what one `GET` costs. | from user (Q1), AC-12 |
| D2 | The reason of an attempt that saved nothing is kept in process memory per repository, until the next generation or an API restart. It is not in the DB. | from user (Q1), AC-11 |
| D3 | Routes use the same cleaning as Blast Radius: real `METHOD /path` only, no test files. A client file that calls `api.get('/x')` can appear as a file with a route. This goes into the README. | from user (Q2), from code (`server/src/modules/blast/blast.domain.ts:16`) |
| D4 | New facade read `getRepoFacts`: all ranked files, file facts, import edges, and whether facts and graph are available. `getTopFilesByRank` is not used: it reads a limited number of rows before filtering, and its filter misses `test/` and `migrations/` in the repository root. | from code (`server/src/modules/repo-intel/service.ts:807`, `:881`) |
| D5 | Equal ranks are ordered by path in SQL and in the import chains. | from spec (Terms), from code (`repo-intel/repository.ts:477`, `service.ts:857`) |
| D6 | "Exists in the clone" = `readContainedFileResult(root, path, { maxBytes: 0 })` does not answer `not_found`; it reads no content. Paths are checked in rank order until the limit is full, so the limits count shown files. The file list of `walkClone` is not used for this: it leaves out large files and everything after the 5,000th. | AC-20, AC-22, from code (`repo-intel/pipeline/walk.ts:65`, `server/src/platform/contained-read.ts:40`) |
| D7 | "No source files" (AC-6) and M use `walkClone().stats.totalCandidates`, which counts files before the size and number limits. When N < M and no listed reason applies (the clone moved after indexing), the warning shows the numbers alone. | AC-14 |
| D8 | "Imported by no test file" needs the import graph. When the last index run could not build it (`stats.graphFailed` or `stats.softBudgetReached`), only the TODO/FIXME group is used, even if old edges are still stored. A graph that was built and has no edges is a normal graph. | AC-21, AC-24, from code (`repo-intel/pipeline/full.ts:215-270`, `incremental.ts:219-257`) |
| D9 | The call uses `maxRetries: 0`. An answer whose overview is empty counts as `invalid_answer`. | AC-8, AC-9, from code (`reviewer-core/src/llm/openrouter.ts:61`) |
| D10 | Failure reasons come from the error: `ConfigError` → no key, `timed out` → timeout, `failed schema` → invalid answer, anything else → call failed. All three providers use these words. The provider's own text is neither shown nor logged. | AC-9, AC-29, from code (`openrouter.ts:117`, `server/src/adapters/llm/openai.ts:134`, `anthropic.ts:149`) |
| D11 | The model returns the diagram as nodes and edges. Code builds the Mermaid text with its own node IDs and labels limited to letters, digits, space and `._/-:()@+,*`. Links, images, styles and HTML in a diagram are therefore impossible. The field is `.nullable().catch(null)`, so a malformed or missing diagram becomes null and the rest of the answer stays valid. | AC-15, AC-16, AC-28 |
| D12 | Model text is shown as plain text; only parts in backticks become `<code>`. The shared `Markdown` component is not used, because it makes links. | AC-28 |
| D13 | 32,000 characters cover the system and the user message together. Every block has a constant label and its own limit, applied to the escaped content before the block is built, so a closing tag is never cut. The repo map gets the room that is left. File names stand inside the blocks, never in a label. | AC-27, Non-functional, from code (`reviewer-core/src/prompt.ts:48`) |
| D14 | `maxTokens` 8,000, `temperature` 0.2 and at most 12 diagram nodes. | assumption; a cut answer: U2.6, real use: U2.8 |
| D15 | No own time limit on the model call. The longest wait depends on the provider: OpenRouter waits 90 s per try and may retry twice, about 4.5 minutes; OpenAI and Anthropic stop after 60 s per try. | from code (`openrouter.ts:54-55`, `server/src/adapters/llm/openai.ts:15`, `anthropic.ts:16`), edge case "connection breaks" |
| D16 | NUL and lone surrogates are removed from dependencies, comments and model texts before saving. A README with NUL counts as unreadable. | from code (`server/INSIGHTS.md`, 2026-12-25) |
| D17 | The old `Onboarding`, `OnboardingSection` and `OnboardingLink` contracts are replaced. Their only user is `server/test/contracts.test.ts`. | from code |
| D18 | All index and clone reads of a generation run in one place of the existing per-repository index queue (`readStable`), so no index run or clone sync changes the data meanwhile. The model call is outside. If a run is in progress on a usable index, the user sees the normal progress until it ends, at most 120 s. That is the time after which the job runner gives up a run; then the data is read without a place in the queue. An index that is not usable is not waited for. | AC-14, AC-25, from code (`repo-intel/service.ts:129`, `pipeline/incremental.ts:207-272`, `server/src/platform/jobs.ts:44`) |
| D19 | Comments come from the ast-grep parser the indexer already uses: `parseComments` in the adapter, `getComments` in the facade, for at most 50 files. | AC-21, from code (`server/src/adapters/astgrep/index.ts:173`) |

### Design

**Data** — table `onboarding` (`server/src/db/schema/context.ts:120`) as it is. `json` holds the tour without `generated_at`, which comes from the column. A row that does not match the contract counts as "no tour".

**Contracts** — `contracts/knowledge.ts`, both copies:
```ts
OnboardingReason = 'no_clone'|'no_source_files'|'index_off'|'index_missing'|'index_degraded'|'index_failed'
                 |'no_api_key'|'model_timeout'|'model_failed'|'invalid_answer'
OnboardingFact   = { kind:'entry', routes: string[], crons: string[] } | { kind:'chain', files: string[] }
                 | { kind:'comment', line: int, text } | { kind:'no_test' }
OnboardingFile   = { path, text: string|null, fact: OnboardingFact|null }
Onboarding       = { reason: OnboardingReason|null,        // null = full tour
                     commit: string|null, generated_at,
                     index: { files: int, source_files: int,
                              warning: ('over_limit'|'too_large'|'incomplete')[]|null }|null,
                     overview: { text: string|null, diagram: string|null, dependencies: string[],
                                 folders: string[], routes: int|null },
                     critical_paths: OnboardingFile[], commands: string[],
                     reading_path: OnboardingFile[], first_tasks: OnboardingFile[],
                     missing: ('critical_paths'|'reading_path'|'first_tasks')[] }  // index data not available
OnboardingState  = { tour: Onboarding|null, unavailable: 'no_clone'|'no_source_files'|null,
                     generating: boolean, outdated: boolean, failure: OnboardingReason|null }
```
`warning: null` means no warning; `[]` means numbers only (D7).
`missing` is decided on the server: critical paths need facts and graph, the reading path needs ranks, first tasks need ranks and graph. A tour made without an index lists all three. `routes` is null when facts are not available.

**API** (module `onboarding`, every route scoped by `getContext`)
| Route | Answer | Errors |
|---|---|---|
| `GET /repos/:id/onboarding` | `OnboardingState`; walks the clone only while no tour is saved | 404 repository |
| `POST /repos/:id/onboarding` (5/min, as conventions) | waits for the generation, then the same `OnboardingState` | 404 repository |

A skeleton, a kept tour and a missing clone are answers with status 200, not HTTP errors.

**Core** — both routes first find the repository in the workspace, else 404 (AC-5). Only then does POST enter `SingleFlight`, keyed by repository; `generate` runs inside it:
1. `readCloneHead` and source files (AC-6) → index usable? (AC-7). If not, the skeleton is made at once.
2. Inside `readStable` (D18): the index state again, clone facts, `getRepoFacts`, `getCriticalPaths`, `getRepoMap`, the picks, `getSymbolsInFiles`, `getComments`. If the index is no longer usable, a skeleton with that reason.
3. Outside the queue: one call → apply the answer → save or keep (AC-10, AC-11) → one log record.

**UI** — `/repos/:repoId/onboarding`: contents on the left, header and five cards on the right.
- States in this order: unknown repository → loading → load error with Retry (only without data) → no tour: `unavailable` message or Generate → tour.
- Banners above the cards: `failure`, `outdated`, skeleton reason, index warning.
- Strings: `client/messages/en/onboarding.json`, rewritten.

### Work units

```
U1 — Contracts, index read, picking rules   agent: main   wave: —
depends_on: —
covers: AC-7, AC-13, AC-14, AC-17, AC-18, AC-20, AC-21, AC-22, AC-23, AC-24 (rules); Compatibility
model: —
owns (create/modify):
  server/src/vendor/shared/contracts/knowledge.ts, client/src/vendor/shared/contracts/knowledge.ts [edit]
  server/src/modules/repo-intel/{types,repository,service}.ts [edit]
  server/src/modules/blast/blast.domain.ts [edit: export isRealEndpoint only]
  server/src/adapters/astgrep/index.ts [edit: add parseComments only]
  server/src/modules/onboarding/constants.ts, server/src/modules/onboarding/tour.domain.ts [new]
  server/test/onboarding-tour.test.ts [new]
  server/test/contracts.test.ts, server/test/repo-intel-facade-degraded.test.ts [edit]
  server/test/astgrep.test.ts, server/test/repo-intel-concurrency.test.ts [edit]
reads (do not edit): the spec, .agents/agents/implementer-backend.md, server/AGENTS.md, server/INSIGHTS.md,
  server/src/modules/repo-intel/{README.md,INSIGHTS.md,constants.ts,pipeline/full.ts},
  server/src/modules/blast/constants.ts, server/src/modules/smart-diff/classify.domain.ts
provides:
  the contracts above
  RepoIntel.getRepoFacts(repoId) → { files: string[], facts: { file, endpoints, crons }[], imports: { from, to }[],
    available: { facts: boolean, graph: boolean } }   (files in rank order; all empty and false when indexing is off)
  RepoIntel.getComments(repoId, paths) → { file, line, text }[]   ([] when indexing is off; a file that cannot be parsed is skipped)
  RepoIntel.readStable(repoId, read, opts?: { waitMs }) → the result of read()   (D18)
  tour.domain.ts: indexProblem, isOutdated, indexSummary, missingSections, pickCriticalPaths, pickReadingPath, pickFirstTasks,
    findTaskComment, runCommands, cleanText
consumes: isTestFile (blast.domain), matchesGlob (smart-diff)
skills: onion-architecture, drizzle-orm-patterns, zod, typescript-expert
steps:
  1. Write the tests of U1.2–U1.10 from the ACs and see them fail.
  2. Replace the three Onboarding contracts, then copy the file to the client byte for byte. Update contracts.test.ts.
  3. repo-intel: add a file_facts read for the whole repository, path as the second sort key in getRankedPaths, a path
     tie-break in getCriticalPaths, and getRepoFacts. `available` comes from the stored `stats`: graph is false after
     graphFailed or softBudgetReached; facts is false only after softBudgetReached with no stored facts. IndexState and
     GET /index-state do not change. parseComments goes into the ast-grep adapter, getComments into the facade.
     readStable uses the queue of runExclusive but never joins another waiting call. waitMs limits only the wait for the
     turn, not the read; a place that was given up does nothing when its turn comes.
  4. constants.ts: limits 5 / 8 / 3 / 50 and the globs of files not worth reading: *.d.ts, *.config.*, .*rc.*, vitest.*,
     jest.*, **/migrations/**, **/__mocks__/**, **/__fixtures__/**. Tests are recognised by isTestFile.
  5. tour.domain.ts: no I/O of its own. The pick functions receive `exists(path)` as a parameter and call it in rank order
     until the limit is full. findTaskComment gets the parsed comments, takes the first whole word TODO or FIXME, and
     returns its line and the rest of that line, at most 200 characters.
  6. runCommands returns constants only: `<pm> install`, `cp .env.example .env`, `docker compose up -d`,
     `<pm> run dev` or `<pm> run start`. Lock file order: pnpm, yarn, npm.
done when:
  U1.1 check-shared-sync.sh passes; contracts.test.ts parses a full tour, a skeleton and a state, and rejects an unknown reason.
  U1.2 Critical paths: files with routes or crons in rank order, topped up from chains, at most 5, no test file, no duplicate;
       a full URL or `${` is not a route (AC-17).
  U1.3 Reading path: 8 files in rank order; leaves out test/a.js, migrations/1.js, x.d.ts, a.config.ts and a path that is
       not in the clone (AC-20, AC-22).
  U1.4 First tasks: comment files before untested files, one per file, at most 3, only among the first 50; the 51st is never
       taken. "// TODO x" in a string and in a template literal is no comment; a trailing comment and a word inside a multi-line
       block comment without `*` are. With graph available and no edges there are "missing test" tasks; with graph not
       available and old edges there are none (AC-21, D8, D19).
  U1.5 Commands: a table of cases for each lock file, no lock, dev and start, only start, no package.json, each other file
       missing; the order is fixed and script contents never appear in the result (AC-18).
  U1.6 indexProblem gives the right reason for off, never built, degraded and failed, and null for full and partial (AC-7);
       isOutdated covers no commit, same commit, other commit and unknown index commit (AC-13).
  U1.7 indexSummary: N below M, each of the three reasons, no reason, partial with N = M, and no warning (AC-14).
       missingSections: with ranks but no graph, critical paths and first tasks are listed and the reading path is not;
       without an index all three are listed (AC-24).
  U1.8 With indexing off getRepoFacts and getComments are empty. `available.graph` is false for a failed graph with old edges
       still stored, and true for a partial index with parse errors and no edges.
  U1.9 getComments on a file with one 400 KB line of slashes ends within the default test timeout.
  U1.10 readStable starts only after the running index run has ended, and an index run started meanwhile waits for it. After
       waitMs it reads without a place, and the place it gave up does not read again (D18).
verify:
  srv typecheck && srv exec vitest run test/onboarding-tour.test.ts test/contracts.test.ts test/repo-intel-facade-degraded.test.ts test/repo-intel-blast.test.ts test/blast-domain.test.ts test/astgrep.test.ts test/repo-intel-concurrency.test.ts test/repo-intel-resync.test.ts
  onion && bash "$ROOT/scripts/check-shared-sync.sh" && cli typecheck
```

```
U2 — Generation, storage, routes   agent: main   wave: —
depends_on: U1
covers: AC-5, AC-6, AC-7, AC-8, AC-9, AC-10, AC-11, AC-12, AC-13, AC-14, AC-15, AC-16, AC-22, AC-23, AC-25 (commit), AC-27, AC-28 (diagram), AC-29
model: —
owns (create/modify):
  server/src/modules/onboarding/{clone-facts.ts,answer.domain.ts,service.ts,repository.ts,routes.ts} [new]
  server/src/prompts/onboarding.system.md [edit: full rewrite]
  server/src/modules/index.ts, server/src/platform/single-flight.ts [edit]
  server/test/onboarding.it.test.ts [new]
  server/test/onboarding-tour.test.ts, server/test/safe-fetch.test.ts [edit]
reads (do not edit): the spec, .agents/agents/implementer-backend.md, server/src/modules/conventions/{repository,routes}.ts,
  server/src/modules/intent/service.ts, server/src/modules/repo-intel/{service.ts,pipeline/walk.ts},
  server/src/platform/{contained-read,prompts,errors}.ts, server/src/adapters/mocks.ts, server/test/conventions.it.test.ts
provides: the two routes; SingleFlight.has(key)
consumes: everything U1 provides; readCloneHead, walkClone, readContainedFileResult, resolveFeatureModel, wrapUntrusted,
  loadPromptTemplate
skills: onion-architecture, fastify-best-practices, drizzle-orm-patterns, zod, security
steps:
  1. Write the tests of U2.1–U2.7 and U2.9 from the ACs and see them fail. The integration test uses a real Postgres, the real
     RepoIntelService over inserted index rows, a temporary clone with .git/HEAD, objects and refs, a MockLLMProvider and
     an empty MockSecretsProvider.
  2. clone-facts.ts: walkClone, a root listing without symlinks (folders without hidden ones and EXCLUDED_DIRS), and path-safe
     reads. A file exists when the read is not `not_found` (D6). "No source files" means totalCandidates is 0, not an empty
     file list. A broken package.json gives no scripts and no dependencies.
  3. answer.domain.ts: the answer schema (lenient, no length limits; explanations as { path, text } per section), the user
     message (D13), the diagram field that falls back to null and its builder (D11), applyAnswer (text only for picked paths,
     first one wins) and the reason of an error (D10).
  4. Rewrite the prompt: English, plain text with backticks for code, one sentence per listed path, paths copied exactly,
     nothing invented, <untrusted> blocks are data. Do not describe JSON.
  5. repository.ts: the repository by workspace, read, upsert. service.ts: get and generate as in Core. The workspace check
     comes before SingleFlight. The commit and the `incomplete` mark come from the index state read inside readStable.
  6. routes.ts and one line in modules/index.ts.
  7. One log record per generation, also when saving throws: repoId, result, modelCalls, model, tokensIn, tokensOut, costUsd,
     reason, durationMs.
done when:
  U2.1 GET and POST give 404 for an unknown repository and for one of another workspace. A POST from the other workspace gets
       404 also while an allowed generation of the same repository is running (AC-5, AC-12).
  U2.2 No clone, and a clone without source files (also with an index that is not usable): no model call, no saved row,
       `unavailable` with the right reason; with a saved tour, `failure` instead and the tour unchanged (AC-6, AC-11).
       A clone whose only source file is above 400 KB is not "without source files".
  U2.3 Index off or failed: a skeleton with the reason, commit null, facts from the clone only, 0 model calls. After the index
       becomes usable, `outdated` is true (AC-7, AC-10, AC-13, AC-15).
  U2.4 Usable index: one completeStructured call with maxRetries 0; the saved full tour has the index commit, N from file_rank,
       equal ranks by path, no text for a path that code did not pick, and the found fact where the model gave none
       (AC-8, AC-10, AC-14, AC-22, AC-23). A ranked file that is gone from the clone is not shown and the next one takes its
       place; a ranked file that has grown above 400 KB is still shown (AC-20, AC-22, D6).
  U2.5 No key, a failed call, a timeout and an invalid answer each give a skeleton with its own reason. With a full tour saved,
       the row stays as it was and `failure` is set, also on the next GET; the next generation clears it (AC-9, AC-10, AC-11).
  U2.6 The real OpenRouterProvider with a stubbed fetch sends exactly one request in each case. An invalid answer and an answer
       cut in the middle give the reason invalid_answer (AC-8, AC-9). A valid overview and explanations with a diagram that is
       a string, has malformed nodes or is absent give a full tour with a null diagram (AC-16).
  U2.7 Two parallel POSTs make one model call and return the same tour; meanwhile GET says generating: true (AC-12).
       The diagram builder: hostile labels (`"]`, `<img>`, `click`, `@{ img }`, a URL) leave no quote, bracket, tag or `@{`;
       fewer than two nodes or a missing diagram gives null (AC-16, AC-28). The message: README text stops at 8,000 characters;
       block labels are constants. With an oversized README, dependency list and comments, all full of `</untrusted>`, and a
       file name that holds quotes, a line break and `</untrusted>`, every opened block is closed, no repository text is
       outside a block, and system + user is at most 32,000 characters. A missing, unreadable or NUL README still gives a
       full tour (AC-27). The log: one record with the
       fields of step 7 for a full tour, a skeleton and a refusal; a marker text from a file and from the answer is not in
       it (AC-29). A NUL in the answer is saved without an error (D16).
  U2.8 One real generation on the repository for the live check gives a full tour. Note tokensOut, cost and duration from the
       log, and the time of one GET before the tour exists (D1, D14). No threshold and no automatic repeat.
  U2.9 A usable index at commit A and a refresh to commit B that is held in the graph build, after its first rows are written:
       POST makes no model call yet and GET says generating: true. After the release the tour has commit B and the facts of B
       (AC-14, AC-25, D18). With a first index run held the same way, POST returns the skeleton without waiting (AC-7).
verify:
  srv typecheck && srv exec vitest run test/onboarding-tour.test.ts test/safe-fetch.test.ts
  itenv srv exec vitest run test/onboarding.it.test.ts --reporter=verbose     # the tests must run, not be skipped
  onion
  curl -s -X POST "http://localhost:3001/repos/$REPO_ID/onboarding"           # U2.8, with the dev stack running
```

```
U3 — Page and menu   agent: main   wave: —
depends_on: U2
covers: AC-1, AC-2, AC-3, AC-4, AC-6, AC-9, AC-11, AC-12, AC-13, AC-14, AC-15, AC-16, AC-18, AC-19, AC-20, AC-23, AC-24, AC-25, AC-26, AC-28; Accessibility
model: —
owns (create/modify):
  client/src/app/repos/[repoId]/onboarding/page.tsx [new]
  client/src/app/repos/[repoId]/onboarding/_components/OnboardingView/{OnboardingView.tsx,index.ts,styles.ts,OnboardingView.test.tsx} [new]
  client/src/app/repos/[repoId]/onboarding/_components/TourSections/{TourSections.tsx,index.ts} [new]
  client/src/lib/hooks/onboarding.ts [new], client/src/lib/hooks/index.ts [edit]
  client/src/vendor/ui/nav.ts, client/src/vendor/ui/nav.test.tsx [edit]
  client/src/components/app-shell/helpers.ts [edit], client/src/components/app-shell/helpers.test.ts [new]
  client/messages/en/onboarding.json [edit: full rewrite]
reads (do not edit): the spec, .agents/agents/implementer-frontend.md, client/AGENTS.md, client/INSIGHTS.md,
  demo-video/l05/design/onboarding-1-top.jpg, demo-video/l05/design/onboarding-2-bottom.jpg,
  client/src/app/repos/[repoId]/context/_components/ProjectContextView/ProjectContextView.tsx,
  client/src/app/repos/[repoId]/conventions/_components/ConventionCard/ConventionCard.tsx (copy with a toast),
  client/src/components/mermaid-diagram/MermaidDiagram.tsx, client/src/lib/{github-urls.ts,providers.tsx,repo-context.tsx}
provides: useOnboarding(repoId), useGenerateOnboarding(repoId)
consumes: the two routes; OnboardingState (type-only import)
skills: frontend-architecture, react-best-practices, next-best-practices, react-testing-library, security
steps:
  1. Write the tests from the ACs and see them fail.
  2. Hooks: the query with staleTime 0, refetchOnWindowFocus "always" and refetchInterval 3000 while data.generating, else 10000
     (D1). The mutation
     cancels running reads, then puts the answer into the cache; on error it invalidates the query, so a broken connection falls
     back to the poll. It skips the global toast.
  3. Menu entry `onboarding-tour` between Pull Requests and Project Context, icon Boxes. activeKeyFor matches only
     /repos/<id>/onboarding.
  4. OnboardingView: states, header, banners; keyed by repoId. A load error replaces the page only when there is no data.
  5. TourSections: contents links to section ids, five cards, the "written by AI" mark when a section has model text.
     Open is a link in a new tab named with its file; copy is an IconBtn named with its command.
  6. An empty section says "the index data is missing" when tour.missing names it, otherwise "nothing was found".
     The commands section always uses "nothing was found".
done when:
  U3.1 nav.test.tsx has the new order; activeKeyFor gives onboarding-tour for /repos/x/onboarding and "" for /onboarding (AC-1).
  U3.2 Loading, load error with Retry, unknown repository, Generate, and both `unavailable` messages without a Generate button;
       opening the page sends no POST (AC-3, AC-4, AC-6).
  U3.3 A full tour shows the repository name, the time, N, five sections in order, and contents links whose targets exist (AC-2).
  U3.4 A press sends one POST and disables the button at once, while the POST is still pending. generating: true after a reload
       shows progress with the button disabled and the saved tour visible. A page that is already open with generating: false
       shows the progress and then the new tour with no click, focus or reload (AC-12).
  U3.5 `failure` is an alert above the unchanged tour; `outdated` shows the hint with Regenerate; the warning shows N of M with
       each reason, and numbers alone for []; a skeleton names its reason and says it was made without AI
       (AC-9, AC-11, AC-13, AC-14, AC-26).
  U3.6 Each fact kind is shown when text is null, a reading path file shows only its path; a skeleton overview shows
       dependencies, folders and routes; one tour with two empty sections, only one of them in `missing`, shows both different
       explanations (AC-15, AC-23, AC-24).
  U3.7 Copy puts exactly the command into the clipboard and confirms; a rejected write shows an error (AC-19).
  U3.8 Links point to the blob at tour.commit in a new tab; without a commit there are no Open buttons and no file links (AC-25).
  U3.9 Text with `![x](https://e.tld/a.png)`, `<img>` and a URL gives no img and no link; an invalid or missing diagram leaves
       the overview text (AC-16, AC-28).
  U3.10 The page is opened next to the design in a full, a skeleton, a "no clone" and a generating state.
verify:
  cli typecheck && cli test
```

```
U4 — Documentation   agent: main   wave: —
depends_on: PASS of plan-verifier
covers: — documentation of finished behaviour
model: —
owns (create/modify): README.md, TESTING.md, server/README.md, client/README.md, server/src/modules/repo-intel/README.md [edit]
reads (do not edit): .agents/agents/doc-writer.md, the spec, this plan, the changed code
provides / consumes: —
skills: —
steps: the M5 row and one bullet in README.md; the two routes, the rules in short and the known limitation of D3 in
  server/README.md; the route map in client/README.md; getRepoFacts, getComments and readStable in the repo-intel README; the new tests in TESTING.md.
  No new module README.
done when: U4.1 every route, function and file named in the docs exists; U4.2 the limitation of D3 is written down.
verify: grep each named path and symbol
```

Commands used above. Run them from any folder; they work with bash 3.2:
```bash
ROOT=/Users/ihorka/Projects/_test-apps/dev-digest
NODE_BIN="$HOME/.nvm/versions/node/v24.22.2/bin"
export PATH="$NODE_BIN:$PATH" pnpm_config_verify_deps_before_run=false
srv()   { (cd "$ROOT/server" && /opt/homebrew/bin/pnpm "$@"); }
cli()   { (cd "$ROOT/client" && /opt/homebrew/bin/pnpm "$@"); }
onion() { (cd "$ROOT" && "$NODE_BIN/node" .agents/skills/onion-architecture/scripts/check-onion.mjs); }
itenv() { ( export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock" TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true; "$@" ); }
```

### Execution order
The main session does every unit itself and starts no implementer, test-writer or doc-writer. One commit per line, no push, never `server/src/adapters/git/simple-git.ts`.

1. **U1** → `verify` passes → commit `feat(server): onboarding contracts and picking rules (SPEC-02 AC-7, 13, 14, 17, 18, 20–24)`.
2. Ask the user for the live check repository and add it in the UI. Wait until it is indexed.
3. **U2** → `verify` passes → commit `feat(server): onboarding generation and routes (SPEC-02 AC-5–16, 22, 23, 25, 27–29)`.
4. **U3** → `verify` passes and the quick look is done → commit `feat(client): onboarding page (SPEC-02 AC-1–4, 6, 9, 11–16, 18–20, 23–26, 28)`.
5. **Reviews start here** ("After the code" in root `AGENTS.md`): `architecture-reviewer` with `model: opus` (new module, new queries, repository text in a prompt) in parallel with the bug review → fixes, commit `fix(…)`.
6. Live check below → `plan-verifier`.
7. After `PASS`: **U4** → commit `docs: …`.

**Live check procedure**

It uses the user's repository (R) and `acme/payments-api`, which the seed creates without a clone (`server/src/db/seed.ts:105`). Before L1, delete the tour that U2.8 saved for R: `delete from onboarding where repo_id = '<id of R>'` (psql in container `devdigest-postgres`). Nothing else is deleted. The fixture data of SPEC-01 is not touched.

"Index off" changes no user setting. Stop the stack and start it with one extra variable, `REPO_INTEL_ENABLED=false`, in front of the `scripts/dev.sh --no-seed` command from `AGENTS.local.md`. The variable wins over `server/.env` for that process only. To restore exactly, stop the stack and start it without the variable.

| # | Steps | Expected | AC |
|---|---|---|---|
| L1 | Open Onboarding Tour for `acme/payments-api`, then open `/onboarding` | "no local clone", no Generate; `/onboarding` is the add screen and the entry is not highlighted | 1, 6 |
| L2 | Index off. Open R, press Generate, reload | a skeleton that names the reason and "made without AI", no Open buttons; it is still there after the reload; log: `modelCalls: 0` | 3, 7, 10, 24–26, 29 |
| L3 | Index on. Open R in two windows side by side and wait until both show the page. Press Regenerate in the first, do not touch the second. While it runs, reload the first | the hint before pressing; progress in the second within about 10 s and in the first after its reload; the tour appears in both without a click; one log record with `modelCalls: 1`, tokens and cost. If only one page can be visible at a time, switch to the second instead: it catches up on focus, and U3.4 covers the visible case | 2, 8, 10, 12, 13, 29 |
| L4 | Compare R's tour with its clone and with `select file_path from file_rank where repo_id = … order by rank desc, file_path` | files, order, commands and commit match; Open and the file links open GitHub at that commit; copy works; the diagram is drawn; all of it works with the keyboard | 15, 17–21, 23, 25, 26 |
| L5 | Index off again. Press Regenerate, reload | the reason as an error, the full tour unchanged, both also after the reload; `modelCalls: 0` | 11, 12, 29 |
| L6 | Start the stack without the variable, open R | the error is gone, the tour is there | restore |

### Test plan
- **Server unit:** `onboarding-tour.test.ts` [new]; `contracts`, `repo-intel-facade-degraded`, `repo-intel-concurrency` (readStable), `astgrep` (comments) and `safe-fetch` (SingleFlight) extended.
- **Server integration:** `onboarding.it.test.ts` [new].
- **Client (RTL):** `OnboardingView.test.tsx`, `app-shell/helpers.test.ts` [new]; `nav.test.tsx` extended.
- **e2e:** no new flow; the existing `06-onboarding` is `CI only`. The local check of the same screen is L1.
- **Rules from the ACs:** each test name starts with its AC, for example `AC-17: …`, so the matrix AC → unit → test → commit can be built with `grep`.
- **Architecture invariants, checked apart from the ACs:**
  - `onion` has no new violation.
  - `check-shared-sync.sh` passes.
  - The branch changes nothing in `reviewer-core/`, `server/src/db/` or `server/src/platform/local-only.ts` for this feature, and in `server/src/adapters/` only `astgrep/index.ts`.
- **Final full check:** `srv typecheck`; `itenv srv test`; `onion`; `cli typecheck`; `cli test`; `bash "$ROOT/scripts/check-shared-sync.sh"`; in `mcp/`: `"$NODE_BIN/npm" run typecheck` and `"$NODE_BIN/npm" test`.

### Coverage
One unit = one commit (see Execution order).

| AC | Units | How it is verified |
|---|---|---|
| AC-1 | U3 | U3.1; live check: L1; `CI only`: flow 06 |
| AC-2 | U3 | U3.3; live check: L3 |
| AC-3 | U3 | U3.2; live check: L2 |
| AC-4 | U3 | U3.2 |
| AC-5 | U2 | U2.1 |
| AC-6 | U2, U3 | U2.2, U3.2; live check: L1 |
| AC-7 | U1, U2 | U1.6, U2.3, U2.9; live check: L2 |
| AC-8 | U2 | U2.4, U2.6; live check: L3 |
| AC-9 | U2, U3 | U2.5, U2.6, U3.5 |
| AC-10 | U2 | U2.3, U2.4, U2.5; live check: L2, L3 |
| AC-11 | U2, U3 | U2.2, U2.5, U3.5; live check: L5 |
| AC-12 | U2, U3 | U2.1, U2.7, U3.4; live check: L3, L5 |
| AC-13 | U1, U2, U3 | U1.6, U2.3, U3.5; live check: L3 |
| AC-14 | U1, U2, U3 | U1.7, U2.4, U2.9, U3.5 |
| AC-15 | U2, U3 | U2.3, U3.6; live check: L4 |
| AC-16 | U2, U3 | U2.6, U2.7, U3.9 |
| AC-17 | U1 | U1.2; live check: L4 |
| AC-18 | U1, U3 | U1.5, U3.7; live check: L4 |
| AC-19 | U3 | U3.7; live check: L4 |
| AC-20 | U1, U3 | U1.3, U3.6; live check: L4 |
| AC-21 | U1 | U1.4, U1.8, U1.9; live check: L4 |
| AC-22 | U1, U2 | U1.3, U2.4 |
| AC-23 | U1, U2, U3 | U1.2, U1.4, U2.4, U3.6; live check: L4 |
| AC-24 | U1, U3 | U1.7, U3.6; live check: L2 |
| AC-25 | U2, U3 | U2.9, U3.8; live check: L2, L4 |
| AC-26 | U3 | U3.5, U3.3; live check: L2, L4 |
| AC-27 | U2 | U2.7 |
| AC-28 | U2, U3 | U2.7, U3.9 |
| AC-29 | U2 | U2.7; live check: L2, L3, L5 |
| Non-functional | U1, U2, U3 | input size: U2.7; saved tour without a model call: L2 log, U3.2; keyboard: L4; contract copies: U1.1 |

### Risks & mitigations
| Risk | Impact | Mitigation |
|---|---|---|
| The answer is cut at `maxTokens` and, without a repair, becomes a skeleton | a paid call without a tour | U2.6 tests a cut answer; U2.8 notes real use; lenient schema; a saved full tour stays |
| An index run is in progress when the user presses Generate | the user waits up to 120 s more, seeing the normal progress | D18; only a usable index is waited for |
| An index run hangs longer than 120 s, or the API stops in the middle of one | the rows can be newer than the stored commit | rare; the next index run repairs it and the hint offers Regenerate |
| Polling an open page without a tour walks the clone every 10 s | extra disk reads on a large repository | a hidden tab does not ask; U2.8 notes the time of one GET |
| The model call takes minutes (D15) | a long wait, or a dropped connection | the page polls `generating` and shows the result by itself |
| `tsx watch` or an API restart ends a running generation | nothing is saved, the reason is lost | the saved tour stays; the user presses again |
| NestJS decorators or Next.js route files are not recognised as routes | Critical paths come from import chains | existing limit of the index; choose an Express or Fastify style repository for the check |
| Docker is off, so the integration test is skipped | false green | `--reporter=verbose` must show the tests as run |

### Cross-model review
Codex CLI 0.180.0, model `gpt-6.3-astra`, read-only and static, 2026-12-25. Verdict: "not ready", 10 findings, 2 blockers. The planner checked each one in the code. After these changes no finding is open.

| ID | Severity | Problem | Decision | Settled in |
|---|---|---|---|---|
| X1 | blocker | An incremental index run writes its rows before it moves the commit, so a tour could mix files of commit B with links to commit A | Accepted. The reads take a place in the existing per-repository index queue, without the model call. A first index run is not waited for: the index is not usable yet, so the skeleton comes at once (AC-7). | D18, Core, U1.10, U2.9 |
| X2 | blocker | `SingleFlight` returns the running promise before the workspace check | Accepted. The check runs before `SingleFlight`. | Core, U2.1 |
| X3 | should-fix | The `walkClone` file list leaves out large files and everything after the 5,000th, so it does not prove that a file exists | Accepted. Each picked path is checked in the clone. AC-6 and M use `totalCandidates`. | D6, D7, U1 step 5, U2.2, U2.4 |
| X4 | should-fix | Line search takes `"// TODO"` in a string for a comment | Accepted. The indexer's ast-grep parser already has a `comment` node in all three grammars (`server/node_modules/@ast-grep/napi/lang/*.d.ts`). It needs one small function, replaces the hand-written search, and also finds block comments without a leading `*`. | D19, U1.4, U1.9 |
| X5 | should-fix | "Partial and no edges" does not prove that the import graph failed | Accepted. `getRepoFacts` reports the availability from what the index run stored about itself (`graphFailed`, `softBudgetReached`). | D8, U1.4, U1.8 |
| X6 | should-fix | One flag cannot explain sections that are empty for different reasons | Accepted, same cause as X5. The tour lists the sections whose index data is missing. | Contracts, U1.7, U3.6 |
| X7 | should-fix | A visible second tab that was already open never learns about the generation | Accepted. The page also asks every 10 s when nothing runs. No cross-tab channel: polling needs one line and also shows a finished clone or index. | D1, U3.4, L3 |
| X8 | should-fix | A malformed diagram makes the whole answer invalid and loses the overview | Accepted. The diagram field falls back to null inside the schema. The JSON Schema sent to the provider stays the same (`openai/_vendor/zod-to-json-schema/parsers/catch.js`, `object.js:37`). | D11, U2.6 |
| X9 | should-fix | Block labels are not escaped, and the size limit could cut a block | Partly. The plan already put every repository text inside `<untrusted>`. Constant labels, limits on escaped content before the blocks are built, and hostile tests are added. | D13, U2.7 |
| X10 | minor | The "half of the token limit" check proves little; the 4.5 minutes are only for OpenRouter | Partly. One real generation stays, only to note real numbers. The threshold and the repeat are removed. A cut answer is tested with a stub. | D14, D15, U2.6, U2.8 |

### Open questions
- D8 is a reading of AC-21 and AC-24 for one rare case: the last index run could not build the import graph, so nobody can say that a file has no test. The user sees it when approving the plan. If they disagree, the spec changes first.
- U2.8 needs the repository the user picks. If it is not ready, U2 can be committed without U2.8, but reviews start only after U2.8 is done.

### Sources read
Everything was opened for this plan; no earlier report was reused, but the `spec-creator` findings were verified in the code.
- Rules and docs: root `AGENTS.md`, `AGENTS.local.md`, `TESTING.md`, `specs/README.md`, `specs/SPEC-02-onboarding-generator.md`, `specs/SPEC-01-project-context-folder.plan.md` (parts), `.agents/skills/run-plan/SKILL.md`, `.agents/agents/implementer-backend.md`, `.agents/agents/implementer-frontend.md`, `.agents/skills/onion-architecture/scripts/check-onion.mjs`, `scripts/dev.sh`; `AGENTS.md` of `server`, `client`, `reviewer-core`; `INSIGHTS.md` of `server`, `client`, `repo-intel`; `repo-intel/README.md`.
- Server: `app.ts`; `modules/index.ts`; `modules/repo-intel/{service,types,repository,constants}.ts`; `modules/repo-intel/pipeline/{full,incremental,walk,rank,repo-map}.ts`; `modules/blast/{blast.domain,constants,routes,repository}.ts`; `modules/conventions/{service,repository,routes,constants}.ts`; `modules/intent/{service,helpers,constants}.ts`; `modules/project-context/document-store.ts`; `modules/smart-diff/classify.domain.ts`; `modules/settings/{feature-models,routes}.ts`; `platform/{container,config,contained-read,prompts,resilience,single-flight}.ts`; `adapters/{mocks,llm/openai,codeindex/extract}.ts`; `adapters/astgrep/index.ts` (part); `db/schema/context.ts`; `prompts/onboarding.system.md`; `vendor/shared/adapters.ts`; `vendor/shared/contracts/{knowledge,platform}.ts` (parts).
- Server tests: `contracts.test.ts`, `conventions.it.test.ts`, `repo-intel-facade-degraded.test.ts`, `safe-fetch.test.ts`, `project-context-routes.test.ts` (parts).
- `reviewer-core/src/{prompt,llm/openrouter,llm/structured}.ts`.
- Client: `package.json`; `messages/en/{onboarding,shell}.json`; `vendor/ui/{nav.ts,nav.test.tsx,icons.tsx}`; `vendor/ui/primitives/{Button,IconBtn,MonoLink,EmptyState}.tsx`; `components/app-shell/helpers.ts`; `components/mermaid-diagram/MermaidDiagram.tsx`; `lib/{api,github-urls}.ts`; `lib/{providers,repo-context}.tsx`; `lib/hooks/{index,conventions}.ts`; `ConventionsView` with its test; `ConventionCard.tsx` (part); `ProjectContextView.tsx`.
- Design: `demo-video/l05/design/onboarding-1-top.jpg`, `onboarding-2-bottom.jpg`.
- For the cross-model review: the Codex report; `server/src/adapters/astgrep/index.ts` (whole); `repo-intel/routes.ts`; `server/src/platform/jobs.ts`; `server/test/repo-intel-concurrency.test.ts`; `reviewer-core/node_modules/openai/_vendor/zod-to-json-schema/parsers/{object,catch,effects}.js`.
- Checked by search only: `server/node_modules/@ast-grep/napi/lang/*.d.ts`, `server/src/adapters/llm/anthropic.ts`, `server/src/db/seed.ts`, `e2e/specs/06-onboarding.flow.json`, package READMEs.
