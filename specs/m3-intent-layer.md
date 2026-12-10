# Intent Layer (M3)

Status: in progress (branch `L03`). Plan produced by the `planner` agent from `researcher` (repo + web) and `brainstorm` reports; executed by implementer / test-writer / doc-writer agents in waves.

### Summary
A new server module `intent` works out why a PR exists. It reads the title, body, branch, commits, changed-file stats, linked issues, linked in-repo plans/specs and external plan/spec URLs, parsing them in code. One structured call to the cheap `review_intent` feature model then returns the intent, scope, risk areas, basis, confidence and drift files. A code gate caps the basis and confidence, and the result is cached in the extended `pr_intent` table. The cached intent goes into every review prompt as a wrapped-untrusted `## PR intent (derived)` section, and the resolved spec text goes into the existing `specs` slot. The PR Overview tab gets an `IntentCard`. The trace drawer gets an "Intent" prompt block. Logging covers the Live Log and pino: sources and their statuses, model, tokens, cost, timings, cache hit or miss.

### Goal & scope
**Goal:** every review sees what the PR is meant to do, with each source and how confident the result is. A user sees the same on the PR Overview tab.

**In**
- `pr_intent` columns + generated migration; contract extensions in both `vendor/shared` copies; GitHub port `getFileContent`.
- `server/src/modules/intent/`: GET (get-or-compute) and POST regenerate routes, service with single-flight, source resolver, repository, pure domain helpers.
- The SSRF-guarded fetcher moves to `server/src/platform/` and the skills module keeps using it.
- reviewer-core gets an optional `intent` prompt slot and `PromptAssembly.intent`.
- Run pre-work derives the intent once per batch (best-effort); the trace gets `specs_read`.
- Client: `IntentCard` on Overview, hooks `useIntent` / `useRegenerateIntent`, trace drawer Intent block, new default in the client feature-model registry.
- Seed `pr_intent` row for PR #482; e2e flow 02 asserts the card.
- Docs (doc-writer) and `docs/agent-prompts/README.md` (backend).

**Out**
- Reviewer findings for scope drift (the UI hint only).
- Blast radius card.
- Computing the intent eagerly on sync or poll.
- Jira / Linear / Notion API integrations (those URLs end up `not_fetched`).
- Adding the intent cost to the PR's cost total.
- Editing `server/src/adapters/git/simple-git.ts`, `INJECTION_GUARD`, Host check or loopback binding.
- Changing `octokit.resolveLinkedIssue` (it still feeds `PrDetail.linked_issue`).

### Decisions & assumptions
- **D1** *from caller decision 1, wiring from code:* there is a dedicated module `server/src/modules/intent/` (routes → service → repository), registered with one import and one entry in `server/src/modules/index.ts:11-37`. Reviews reaches it the same way it reaches agents today (`server/src/modules/reviews/service.ts:37-42`). `ReviewService` constructs `new IntentService(container)` and passes it to `ReviewRunExecutor` as a new optional 5th constructor argument `intent?: IntentSource`, where `IntentSource = Pick<IntentService, 'getForReview'>`. Calling another module's service is the accepted pattern, so this is onion-clean. The argument is optional because `server/test/agent-skills.test.ts:147-152` builds the executor with 4 arguments and reads the first `completeStructured` call (`:154`). A mandatory intent call would break that test.
- **D2** *correction to caller decision 1 (cache key):* if `input_hash` includes resolved-source digests, every `GET /pulls/:id/intent`, i.e. every page view, has to fetch issues, docs and URLs just to check staleness. Instead `input_hash = sha256(INTENT_PROMPT_VERSION, title, body, branch, head_sha, sorted detected link refs)`. It is computed from DB data only. If a linked doc changes without the PR changing, nothing recomputes automatically; the user clicks Regenerate. Run pre-work always resolves sources anyway, because it needs the spec text for the `specs` slot. A cache hit there skips only the LLM call.
- **D3** *from caller decision 1:* single-flight per `prId` through a new generic `server/src/platform/single-flight.ts`. One instance lives at module level in `intent/service.ts`, so the route's service instance and the executor's instance share it.
- **D4** *assumption, API shape:* both routes return HTTP 200 with `PrIntentResponse { intent, state: 'fresh'|'stale'|'missing', error }`. A missing model key or an LLM failure is not an HTTP error: the card renders it. Only "PR not in workspace" returns 404. With a sync GET there is no background recompute. "Stale" means a cached record served because the recompute just failed. The client also shows "Updating…" while a regenerate is in flight.
- **D5** *from caller decision 2:* sources are parsed in pure code in `intent/links.domain.ts`.
  - Issues: closing keywords (`close|closes|closed|fix|fixes|fixed|resolve|resolves|resolved`, optional colon), `refs`/`ref`/`part of`/`see`/`related to` `#N`, same-repo `owner/repo#N`, `https://github.com/<owner>/<repo>/issues/N`. Other repos are ignored. Deduped, at most 3.
  - Docs: relative paths and same-repo `github.com/.../blob/<ref>/<path>` ending `.md|.markdown|.txt`. `..`, absolute paths and NUL are rejected. At most 5 doc links.
  - Assumption: a `github.com/<other>/<repo>/blob/...` link becomes an `external_doc` rewritten to `raw.githubusercontent.com`.
- **D6** *from caller decision 2:* repo docs are read at `head_sha` through new port `GitHubClient.getFileContent(repo, path, ref)`, which returns `null` on 404. Fallbacks, in order: a file added in the PR, rebuilt from `pr_files.patch` (only when the hunk header is `@@ -0,0 +1,N @@`); then `readContainedFile` on the clone. The clone is the default branch (`server/src/platform/contained-read.ts:18`), so that source gets `via:'clone'` and a note saying it may be older than the PR.
- **D7** *caller decision 2, security note from code:* external URLs use the moved fetcher. Today's skills fetcher allows plain http and loopback when the user's own URL is localhost (`server/src/modules/skills/url-import.ts:40,94`). For PR-derived (untrusted) URLs, intent calls it with `allowLoopbackUrls:false`: https only, no loopback, no private ranges. Other limits: 10 s timeout, 256 KB cap, text only. HTML is converted to plain text in code. 401/403/redirect-to-login/`not_allowed` give `not_fetched`; other failures give `error`. Stored and logged refs keep only origin + path, because query strings may carry tokens.
- **D8** *from caller decision 2:* every source record is `{kind, ref, status: used|truncated|not_found|not_fetched|error, chars, via?, note?}`. Limits: 8,000 chars per source, 24,000 total, explicit `[truncated]` marker. Every detected link appears in `sources`. Any issue or doc link not `used`/`truncated` caps confidence at medium.
- **D9** *from caller decision 3:* reuse the `review_intent` feature model. Its default changes from `openai`/`gpt-4.1` (`server/src/vendor/shared/contracts/platform.ts:51-57`) to `openrouter`/`deepseek/deepseek-v4-flash`, in both shared copies and in `client/src/lib/feature-models.ts:21-27`. That is the repo's cheap default (`docs/agent-prompts/choosing-a-model.md:33`, the onboarding default, the seeded agents). INSIGHTS reports this model drifting into other languages on long contexts (`reviewer-core/INSIGHTS.md:9`). The intent system prompt therefore demands English, and the input is capped at about 30k chars. See Q1.
- **D10** *from caller decision 4:* LLM schema `IntentExtraction` (server-only, flat, `intent/helpers.ts`, same pattern as `ConventionExtraction`):
  - `intent` (≤300 chars), `in_scope[]` ≤6, `out_of_scope[]` ≤6;
  - `risk_areas[{label, kind: auth|data|dependency|performance|security|api|config|other}]` ≤6;
  - `basis: stated|inferred`, `confidence: high|medium|low`, `unexplained_files[]` ≤50.
- **D11** *from caller decision 4:* the code gate `applyIntentGate`, in order:
  - no description, issue or doc text → basis `inferred`;
  - `inferred` → at most medium;
  - a failed linked doc or issue → at most medium;
  - empty body and no used issue or doc → `low`;
  - `unexplained_files` filtered to real changed paths;
  - strings trimmed and empty items dropped.
- **D12** *from caller decision 5:* `pr_intent` gains `basis`, `confidence`, `risk_areas`, `sources`, `unexplained_files`, `input_hash`, `model`, `provider`, `tokens_in`, `tokens_out`, `cost_usd`, `cost_estimated`, `generated_at`. The migration comes from `pnpm db:generate` as the next one after `0014_*`. It is not applied to the dev DB (Q3). The table has no `workspace_id`, so the repository scopes every read by joining `pull_requests.workspace_id` (`server/src/db/schema/reviews.ts:48-55`).
- **D13** *from code:* the unused `upsertIntent`/`getIntent` in `server/src/modules/reviews/repository/pull.repo.ts:51-72` and `server/src/modules/reviews/repository.ts:133-141` are deleted, so `pr_intent` has exactly one owner (`IntentRepository`). Nothing calls them (grep).
- **D14** *from caller decision 6:* reviewer-core gets `ReviewInput.intent?: Intent` and `PromptParts.intent?: Intent`. A pure exported `renderIntentBlock(intent)` builds the text. It is rendered as `## PR intent (derived)` + `wrapUntrusted('pr-intent', …)`, right after `## PR description`, or right after the task when there is no description. `assembly.intent` = the rendered block. `INJECTION_GUARD` is untouched; it already names "derived intent/scope" (`reviewer-core/src/prompt.ts:18`).
- **D15** *from caller decision 6, assumption on content:* `specs` carries the resolved doc and issue excerpts (header `Source: <kind> <ref> (<via>)`) within the same 24k budget. The trace's `specs_read` lists their refs. The intent's own LLM cost is not added to the agent run's cost (Q4).
- **D16** *from caller decision 7:* in run pre-work, `runLog.step('Deriving PR intent', …, {kind:'tool'})` wraps `getForReview`. That method never throws, so the step always ends "done". Info lines after it: sources summary; `cached (generated …)` or `<provider>/<model> · <in>→<out> tok · $<cost> · <ms>ms`; `basis · confidence`; or `intent unavailable — <reason>; continuing without it` as info, not error. The service also logs pino lines with `{prId, cache: hit|miss|forced, model, provider, sources:[{kind,ref,status,chars}], tokensIn, tokensOut, costUsd, durationMs}` and never logs body, issue or doc text or keys.
- **D17** *from caller decision 8:* client folder `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/IntentCard/`. Strings go in `client/messages/en/brief.json` under `intent.*` and `overview.*`; the hardcoded "Description" in `OverviewTab.tsx:16` moves there. Hooks go in the new `client/src/lib/hooks/intent.ts` with key factory `intentKeys`. The trace block uses `runs.json` `trace.prompt.intent` plus `PROMPT_COLORS.intent`. Settings needs no component change: `SettingsModels.tsx` renders label and description from the registry.
- **D18** *from caller decision 9:* the seed upserts a `pr_intent` row for PR #482 (`onConflictDoNothing`, outside the `if (!pr)` block, so seeding twice stays idempotent). Its `input_hash` comes from the same `computeIntentInputHash` helper. If the hashes differed, the GET would try to recompute; e2e has no key, so it would show "unavailable" and fail. `model:'seed'`, cost null.
- **D19** *assumption:* `GET /pulls/:id/intent` rate cap 60/min, `POST …/regenerate` 5/min (same shape as `EXTRACT_RATE_LIMIT`, `server/src/modules/conventions/constants.ts:45`). Intent LLM call: `temperature 0.1`, `maxTokens 800`, `timeoutMs 30000`, `maxRetries 1`, `sessionId '<owner>/<repo>#<n>:intent'`.
- **D20** *from caller decision 10:* out of scope as listed in Goal & scope.

### Design

**Data** (`server/src/db/schema/reviews.ts`, `prIntent`). Existing columns stay. New columns:
- `basis text` (enum stated|inferred), nullable
- `confidence text` (enum high|medium|low), nullable
- `risk_areas jsonb NOT NULL DEFAULT '[]'`, typed `IntentRiskArea[]`
- `sources jsonb NOT NULL DEFAULT '[]'`, typed `IntentSource[]`
- `unexplained_files jsonb NOT NULL DEFAULT '[]'`, typed `string[]`
- `input_hash text`, `model text`, `provider text`, `tokens_in integer`, `tokens_out integer`
- `cost_usd double precision`, `cost_estimated boolean NOT NULL DEFAULT false`
- `generated_at timestamptz DEFAULT now()`

One generated migration (`0015_*.sql` + snapshot). It is not applied to the dev DB.

**Contracts** (both copies, byte-identical):
- `contracts/brief.ts`:
  - New enums and objects: `IntentBasis`, `IntentConfidence`, `IntentRiskKind`, `IntentRiskArea {label, kind}`, `IntentSourceKind` (`title|description|branch|commits|files|issue|repo_doc|external_doc`), `IntentSourceStatus`, `IntentSource {kind, ref, status, chars:int, via?: github|patch|clone|http|db (nullish), note? (nullish)}`.
  - `Intent` gains nullish `basis`, `confidence`, `risk_areas`, `unexplained_files`, `sources`. `PrBrief` stays compatible.
- `contracts/review-api.ts`:
  - `PrIntentRecord = Intent.extend({pr_id, model?, provider?, tokens_in?, tokens_out?, cost_usd?, cost_estimated?, generated_at?})`, all new fields nullish.
  - New `PrIntentState = enum(fresh|stale|missing)`.
  - New `PrIntentResponse = {intent: PrIntentRecord.nullable(), state, error: {code: string, message: string}.nullable()}`.
  - Error codes: `no_model_key | llm_failed | pr_not_found`.
- `contracts/trace.ts`: `PromptAssembly.intent: z.string().nullish()`.
- `contracts/platform.ts`: `review_intent` default becomes `openrouter` / `deepseek/deepseek-v4-flash`; description "Derives a PR’s intent and scope before review (cheap model)."
- `adapters.ts`: `GitHubClient.getFileContent(repo: RepoRef, path: string, ref: string): Promise<{ content: string; size: number } | null>`.

**API** (`server/src/modules/intent/routes.ts`; `IdParams`; `getContext` → workspace):

| Method / route | Response | Errors |
|---|---|---|
| `GET /pulls/:id/intent` | 200 `PrIntentResponse`. Fresh cache → cached; missing or stale → compute (single-flight); compute failure → cached record + `state:'stale'` + `error`, or `intent:null, state:'missing', error`. | 404 PR not in workspace; 422 bad uuid; 429 over 60/min |
| `POST /pulls/:id/intent/regenerate` | 200 `PrIntentResponse` (forced compute, same failure semantics) | 404, 422, 429 over 5/min |

**Core / pipeline**

`IntentService.compute(pull, {force, preResolved?})`:
1. Repository loads the PR, repo, files and commit messages.
2. `parseIssueLinks` / `parseDocLinks`, then `computeIntentInputHash`.
3. Cache check, skipped when forced.
4. `singleFlight.run(prId)`:
   - `resolveIntentSources` (github lazily, so only when links exist; patch; clone; safe-fetch);
   - `resolveFeatureModel(container, ws, 'review_intent')`;
   - `container.llm(provider)` (a ConfigError maps to `no_model_key`);
   - `completeStructured`, then `applyIntentGate`, then `upsert`, then the pino log.

`getForReview` resolves sources once, reuses them for the compute when needed, and returns `{intent, specs, specsRead, cache, logLines, error}`.

Executor: after `Loading PR diff` (`server/src/modules/reviews/run-executor.ts:100-110`), run the intent step and pass `intent` / `specs` into `reviewPullRequest` (`:209-232`). The trace gets `specs_read` (`:305`).

reviewer-core: `assemblePrompt` section order becomes `task → PR description → PR intent (derived) → Skills → Memory → Repo skeleton → Project context → Callers → Diff`.

**UI**
- Route `/repos/:repoId/pulls/:number?tab=overview`. `OverviewTab` gets `prId` and renders `IntentCard` above Description.
- `IntentCard`:
  - quoted intent;
  - badge `Stated` / `Inferred` plus confidence chip (high ok / medium warn / low danger), with a capped note when a linked source failed;
  - `In scope` / `Out of scope` columns (empty → "Nothing listed");
  - risk chips with an icon per kind;
  - drift hint "N changed files look outside the stated intent" (button with `aria-expanded`, opens the file list);
  - Sources list (collapsed, "Sources (N)") with a status icon per used / truncated / not found / not fetched / error, plus ref and chars;
  - footer: model · cost (`formatUsd`, estimated flag) · generated (`format.relativeTime(date, new Date())`, per `client/INSIGHTS.md:22`) · Regenerate.
- States:
  - loading skeleton ("Deriving intent…");
  - unavailable (`intent:null`): message per code (`no_model_key` links to `/settings/api-keys`, plus a "Choose model" link to `/settings/models`) and a Generate button;
  - query error: compact `ErrorState` with Retry;
  - stale banner (`state:'stale'`, shows the error message);
  - "Updating…" while regenerating, with the old card dimmed;
  - inline regenerate error;
  - legacy rows with null basis or confidence hide the badge.
- Strings: `client/messages/en/brief.json`.
- Trace drawer: `PromptBlock` "PR intent (derived)" between System/Skills and the others, shown when `prompt_assembly.intent != null`.

### Work units

```
U1 — Contracts, pr_intent schema + migration, GitHub getFileContent port   agent: implementer-backend   wave: 0
depends_on: —
owns (create/modify):
  server/src/vendor/shared/contracts/brief.ts [edit]
  server/src/vendor/shared/contracts/review-api.ts [edit]
  server/src/vendor/shared/contracts/trace.ts [edit]
  server/src/vendor/shared/contracts/platform.ts [edit]
  server/src/vendor/shared/adapters.ts [edit]
  client/src/vendor/shared/contracts/brief.ts [edit]      (cp from server)
  client/src/vendor/shared/contracts/review-api.ts [edit] (cp from server)
  client/src/vendor/shared/contracts/trace.ts [edit]      (cp from server)
  client/src/vendor/shared/contracts/platform.ts [edit]   (cp from server)
  client/src/vendor/shared/adapters.ts [edit]             (cp from server)
  server/src/db/schema/reviews.ts [edit]
  server/src/db/migrations/0015_*.sql [new, generated] + server/src/db/migrations/meta/* [generated]
  server/src/adapters/github/octokit.ts [edit]
  server/src/adapters/mocks.ts [edit]
reads (do not edit): server/src/modules/reviews/repository/pull.repo.ts, server/src/modules/settings/feature-models.ts, server/src/vendor/shared/index.ts, docs/agent-prompts/choosing-a-model.md
provides / consumes: provides the types in Design → Contracts (IntentBasis, IntentConfidence, IntentRiskKind, IntentRiskArea, IntentSourceKind, IntentSourceStatus, IntentSource, extended Intent, extended PrIntentRecord, PrIntentState, PrIntentResponse, PromptAssembly.intent); GitHubClient.getFileContent; MockGitHubOptions.files?: Record<string,string> (path → content; missing → null); Drizzle prIntent columns (Design → Data).
skills: zod, postgresql-table-design, security
steps:
  1. Extend brief.ts / review-api.ts / trace.ts per Design (new fields .nullish(); PrBrief unchanged). Export the new names through the existing barrel (index.ts already re-exports brief/review-api/trace; check, don't edit unless a name is missing).
  2. platform.ts: review_intent default → openrouter / deepseek/deepseek-v4-flash, description updated.
  3. adapters.ts: add getFileContent to GitHubClient with a JSDoc (null on 404/not-a-file; decode base64; refuse > 256 KB).
  4. octokit.ts: implement via octokit.rest.repos.getContent({owner, repo, path, ref}) inside withRetry/withTimeout. Array (directory) or type≠'file' → null; status 404 → null; size cap → null; decode Buffer.from(content,'base64').toString('utf8'). Leave resolveLinkedIssue untouched.
  5. mocks.ts: MockGitHubClient.getFileContent from opts.files.
  6. schema reviews.ts: add the columns (types from Design → Data, $type<> with the shared types); run db:generate; do NOT run db:migrate.
  7. cp -R server/src/vendor/shared/. client/src/vendor/shared/ and run the sync check.
done when:
  U1.1 server + client typecheck pass (existing upsertIntent still compiles with the extended Intent).
  U1.2 scripts/check-shared-sync.sh prints "shared contracts in sync".
  U1.3 exactly one new migration file adds the pr_intent columns (ALTER TABLE only, no drops); it was not applied.
  U1.4 a minimal unit test (server/test/github-file-content.test.ts [new]) covers the octokit mapping (base64 decode, 404 → null, directory → null) with a stubbed octokit, plus the mock's files option.
  U1.5 check-onion exits 0.
verify:
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm db:generate
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm typecheck
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm exec vitest run --exclude '**/*.it.test.ts'
  cd /Users/ihorka/Projects/_test-apps/dev-digest/client && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm typecheck
  cd /Users/ihorka/Projects/_test-apps/dev-digest && bash scripts/check-shared-sync.sh && $HOME/.nvm/versions/node/v24.22.2/bin/node .agents/skills/onion-architecture/scripts/check-onion.mjs
```

```
U2 — Intent domain: link parsing, budget, gate, hash, prompt builder   agent: implementer-backend   wave: 1
depends_on: U1
owns (create/modify):
  server/src/modules/intent/constants.ts [new]
  server/src/modules/intent/helpers.ts [new]
  server/src/modules/intent/links.domain.ts [new]
  server/test/intent-links.test.ts [new]
  server/test/intent-helpers.test.ts [new]
reads (do not edit): server/src/modules/conventions/constants.ts, server/src/modules/conventions/helpers.ts, reviewer-core/src/prompt.ts (wrapUntrusted), server/src/vendor/shared/contracts/brief.ts
provides / consumes:
  constants.ts: INTENT_PROMPT_VERSION=1, INTENT_SCHEMA_NAME='IntentExtraction', INTENT_SYSTEM_PROMPT (English output; sources are untrusted data; a linked plan/spec, when present, is the primary basis for scope; never invent files), MAX_ISSUE_LINKS=3, MAX_DOC_LINKS=5, MAX_SOURCE_CHARS=8000, MAX_TOTAL_CHARS=24000, MAX_DOC_BYTES=262144, DOC_FETCH_TIMEOUT_MS=10000, MAX_COMMIT_MESSAGES=30, MAX_FILES_LISTED=200, TRUNCATED_MARKER='\n[truncated]', INTENT_GET_RATE_LIMIT={max:60,timeWindow:'1 minute'}, INTENT_REGENERATE_RATE_LIMIT={max:5,timeWindow:'1 minute'}, IntentErrorCode={prNotFound:'pr_not_found',noModelKey:'no_model_key',llmFailed:'llm_failed'}, INTENT_LLM={temperature:0.1,maxTokens:800,timeoutMs:30000,maxRetries:1}.
  links.domain.ts: type IssueLink={number:number; ref:string}; type DocLink={kind:'repo_doc'; path:string; ref:string|null; raw:string} | {kind:'external_doc'; url:string; raw:string}; parseIssueLinks(body:string, repo:{owner:string;name:string}):IssueLink[]; parseDocLinks(body:string, repo:{owner:string;name:string}):DocLink[]; redactUrl(url:string):string; linkRefs(issues, docs):string[] (sorted, for the hash).
  helpers.ts: IntentExtraction (zod, D10); type ResolvedSource = IntentSource & {text:string|null}; truncateText(text,max)→{text,truncated}; applyBudget(sources:ResolvedSource[], total:number):ResolvedSource[]; contentFromAddedPatch(patch:string):string|null; htmlToText(html:string):string; buildIntentUserMessage({title,branch,body,commits:string[],files:{path,additions,deletions}[],sources:ResolvedSource[]}):string (each source via wrapUntrusted from @devdigest/reviewer-core); applyIntentGate(data:IntentExtraction, ctx:{body:string|null; sources:IntentSource[]; changedFiles:string[]}):Intent (D11); computeIntentInputHash({title,body,branch,headSha,links:string[]}):string (sha256 hex incl. INTENT_PROMPT_VERSION; node:crypto); summarizeSources(sources:IntentSource[]):string; specsForReview(sources:ResolvedSource[]):{specs:string[]; specsRead:string[]} (issue + repo_doc + external_doc with status used|truncated).
skills: zod, security
steps:
  1. constants.ts as listed.
  2. links.domain.ts: regexes per D5 (case-insensitive, optional colon, word boundaries, so "#12" inside a URL fragment or code isn't double-counted); same-repo filter (case-insensitive owner/name); dedupe; caps; path normalisation (posix, strip leading './', reject '..', absolute, NUL, and other extensions); github blob → repo_doc(path, ref); other-repo blob → external_doc on raw.githubusercontent.com; markdown [text](url) + bare URLs + bare relative paths that look like specs/… docs/… *.md.
  3. helpers.ts pure functions as listed; no I/O, no Fastify/Drizzle.
  4. Minimal unit tests: links (closing keywords, refs/part of, owner/repo#N same vs other repo, issue URL, cap 3; relative path, blob URL, traversal rejected, cap 5, query string redacted) and helpers (gate matrix, budget + marker, added-patch rebuild vs modified patch → null, hash stable / changes on body/head/links, htmlToText strips script/style).
done when:
  U2.1 both test files pass; every gate rule in D11 has a case.
  U2.2 no file imports fastify, drizzle, adapters, db (check-onion exit 0).
  U2.3 server typecheck passes.
verify:
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm exec vitest run test/intent-links.test.ts test/intent-helpers.test.ts
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm typecheck
  cd /Users/ihorka/Projects/_test-apps/dev-digest && $HOME/.nvm/versions/node/v24.22.2/bin/node .agents/skills/onion-architecture/scripts/check-onion.mjs
```

```
U3 — reviewer-core intent prompt slot + prompt docs   agent: implementer-backend   wave: 1
depends_on: U1
owns (create/modify):
  reviewer-core/src/prompt.ts [edit]   (NOT INJECTION_GUARD, NOT wrapUntrusted)
  reviewer-core/src/review/run.ts [edit]
  reviewer-core/src/index.ts [edit]
  reviewer-core/test/prompt.test.ts [edit]
  reviewer-core/test/run.test.ts [edit]
  docs/agent-prompts/README.md [edit]
reads (do not edit): server/src/vendor/shared/contracts/brief.ts, server/src/vendor/shared/contracts/trace.ts
provides / consumes: consumes Intent, PromptAssembly.intent (U1). Provides PromptParts.intent?: Intent; ReviewInput.intent?: Intent; export function renderIntentBlock(intent: Intent): string; assembly.intent (string|null).
skills: typescript-expert, security
steps:
  1. renderIntentBlock: "Intent: …", "Basis: <basis> · Confidence: <confidence>" (only the parts present), "In scope:" bullets, "Out of scope:" bullets, "Risk areas: <kind>: <label>; …", "Files the intent does not explain: …" (only when non-empty). Omit empty sections.
  2. assemblePrompt: when parts.intent has a non-empty intent, push `## PR intent (derived)\n${wrapUntrusted('pr-intent', block)}` right after the PR description push (or after the task when there is no description); assembly.intent = block ?? null. Leave INJECTION_GUARD and the system message byte-identical.
  3. run.ts: add intent to ReviewInput (JSDoc: untrusted, derived) and to promptParts.
  4. index.ts: export renderIntentBlock.
  5. Tests: order (description < intent < skills < diff), wrapping, `</untrusted>` inside the intent is escaped, absent intent → prompt byte-identical to today's (snapshot of an existing case), assembly.intent populated; run.test: intent reaches the messages sent to the mock LLM.
  6. docs/agent-prompts/README.md: add "## PR intent (derived)" to the order list, remove the stale `prompt.ts:104-122` line ref (cite assemblePrompt without line numbers), one sentence on basis/confidence.
done when:
  U3.1 reviewer-core npm test + typecheck pass.
  U3.2 git diff of reviewer-core/src/prompt.ts touches neither the INJECTION_GUARD constant nor wrapUntrusted.
  U3.3 the server still type-checks (it consumes reviewer-core source).
verify:
  cd /Users/ihorka/Projects/_test-apps/dev-digest/reviewer-core && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH $HOME/.nvm/versions/node/v24.22.2/bin/npm test
  cd /Users/ihorka/Projects/_test-apps/dev-digest/reviewer-core && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH $HOME/.nvm/versions/node/v24.22.2/bin/npm run typecheck
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm typecheck
```

```
U4 — Move the SSRF-guarded fetcher into platform + single-flight helper   agent: implementer-backend   wave: 1
depends_on: U1
owns (create/modify):
  server/src/platform/url-guard.ts [new]
  server/src/platform/safe-fetch.ts [new]
  server/src/platform/single-flight.ts [new]
  server/src/modules/skills/url-import.ts [edit]
  server/src/modules/skills/url.domain.ts [edit]
  server/test/safe-fetch.test.ts [new]
reads (do not edit): server/src/modules/skills/constants.ts, server/src/modules/skills/service.ts, server/test/skills-injection.test.ts, server/test/skills-import.test.ts
provides / consumes:
  url-guard.ts: isLoopbackHost, isLoopbackIp, isPublicOrLoopbackIp (moved verbatim, pure).
  safe-fetch.ts: fetchPublicText(rawUrl:string, opts:{maxBytes:number; timeoutMs:number; maxRedirects?:number /*default 3*/; allowLoopbackUrls:boolean; accept?:string}): Promise<{text:string; finalUrl:string; contentType:string}>; class SafeFetchError extends Error {code:'invalid_url'|'not_allowed'|'fetch_failed'|'too_large'|'not_text'|'http_status'; status?:number}.
  single-flight.ts: class SingleFlight<K,V> { run(key:K, fn:()=>Promise<V>): Promise<V> } (shares the in-flight promise, deletes on settle).
skills: security
steps:
  1. Move the address helpers to platform/url-guard.ts; skills/url.domain.ts re-exports them (`export { isLoopbackHost, isLoopbackIp, isPublicOrLoopbackIp } from '../../platform/url-guard.js'`) and keeps nameHintFromUrl, so skills-injection.test.ts stays unchanged.
  2. Move parseUrl / assertHostAllowed / readCapped / the redirect loop into safe-fetch.ts, parameterised by opts. allowLoopbackUrls:false ⇒ only https and no loopback addresses at all.
  3. skills/url-import.ts calls fetchPublicText(…, {maxBytes: MAX_IMPORT_BYTES, timeoutMs: URL_FETCH_TIMEOUT_MS, maxRedirects: URL_MAX_REDIRECTS, allowLoopbackUrls: true, accept: <same>}) and maps SafeFetchError → AppError with the SAME codes, messages and HTTP statuses as today (413 too large, 422 others). Keep the content-type refusal message.
  4. Unit tests for safe-fetch (stub global fetch + dns lookup via vi.spyOn): https ok, http public refused, loopback refused when allowLoopbackUrls:false, private IP refused, redirect to private refused, size cap, NUL → not_text, non-2xx → http_status with status. SingleFlight: two concurrent run() calls → fn called once; after settle → called again.
done when:
  U4.1 the existing skills tests pass unchanged (skills-import, skills-injection, skills-library.it if Docker is available).
  U4.2 safe-fetch.test.ts passes.
  U4.3 check-onion exits 0; server typecheck passes.
verify:
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm exec vitest run test/safe-fetch.test.ts test/skills-import.test.ts test/skills-injection.test.ts
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm typecheck
  cd /Users/ihorka/Projects/_test-apps/dev-digest && $HOME/.nvm/versions/node/v24.22.2/bin/node .agents/skills/onion-architecture/scripts/check-onion.mjs
```

```
U5 — IntentCard on Overview + intent hooks + brief strings   agent: implementer-frontend   wave: 1
depends_on: U1
owns (create/modify):
  client/src/lib/hooks/intent.ts [new]
  client/src/lib/hooks/index.ts [edit]
  client/messages/en/brief.json [edit]
  client/src/app/repos/[repoId]/pulls/[number]/page.tsx [edit]
  client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/OverviewTab.tsx [edit]
  client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/styles.ts [edit]
  client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/IntentCard/{IntentCard.tsx,index.ts,styles.ts,constants.ts,helpers.ts,helpers.test.ts,IntentCard.test.tsx} [new]
  client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/IntentCard/_components/IntentScope/{IntentScope.tsx,index.ts} [new]
  client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/IntentCard/_components/IntentSources/{IntentSources.tsx,index.ts} [new]
  client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/IntentCard/_components/IntentFooter/{IntentFooter.tsx,index.ts} [new]
reads (do not edit): client/src/vendor/shared/contracts/{brief,review-api}.ts, client/src/lib/api.ts, client/src/lib/format.ts, client/src/lib/hooks/conventions.ts (pattern), client/src/vendor/ui/primitives/{Badge,Button,Chip,Skeleton,ErrorState,SectionLabel,Card}.tsx, client/src/app/settings/[section]/_components/SettingsView/constants.ts
provides / consumes: consumes GET /pulls/:id/intent and POST /pulls/:id/intent/regenerate → PrIntentResponse (types only from @devdigest/shared). Provides intentKeys = {all:["pull-intent"], detail:(prId)=>["pull-intent",prId]}; useIntent(prId: string|null, opts?: {enabled?: boolean}); useRegenerateIntent(prId: string) (meta.skipGlobalErrorToast, onSuccess → setQueryData(intentKeys.detail)).
skills: —
steps:
  1. hooks/intent.ts via api.ts (type-only imports from @devdigest/shared, per client/INSIGHTS.md:11); add the export to hooks/index.ts.
  2. brief.json: add an `intent` block (title, quote aria, basis.stated/inferred, confidence.high/medium/low, cappedNote, inScope, outOfScope, nothingListed, riskAreas, risk.kind.*, drift (ICU plural {count}), driftShow/driftHide, sources (with count), source.status.*, source.kind.*, footer.model/cost/generated, regenerate, regenerating, updating, staleBanner, loading, unavailable.title, unavailable.no_model_key, unavailable.llm_failed, unavailable.generic, generate, openSettingsKeys, openSettingsModels, loadError, retry) and `overview.description`. Keep the existing keys.
  3. helpers.ts (pure): basisLabelKey, confidenceTone (ok|warn|danger), isCapped(sources), driftCount, sortSources (used → truncated → others), riskIcon via constants.RISK_ICONS (auth→Lock, data→Database, dependency→Package, performance→Gauge, security→Shield, api→Plug, config→Settings, other→Tag; use only icon names that exist in @devdigest/ui icons, otherwise fall back to an existing one), SOURCE_STATUS_ICONS.
  4. IntentCard composes IntentScope (two columns), the risk chips, the drift hint (button aria-expanded + list), IntentSources (collapsed list) and IntentFooter (model · cost · relative time · Regenerate); all states per Design → UI; no hardcoded strings.
  5. OverviewTab: props {prId: string|null; prBody}; render <IntentCard prId> above Description; "Description" via t("overview.description").
  6. page.tsx: pass prId to OverviewTab; in onRunDone also qc.invalidateQueries({queryKey: intentKeys.detail(prId)}) when prId is set.
  7. Minimal tests: helpers.test.ts (tone, capped, drift, sort); IntentCard.test.tsx with mocked hooks: ready state (quote, Stated · High, both columns, chips, drift text), loading, unavailable no_model_key (settings link + Generate calls mutate), stale banner.
done when:
  U5.1 client typecheck + test pass.
  U5.2 no string literals rendered in IntentCard/* or OverviewTab (all via useTranslations("brief")).
  U5.3 no fetch outside lib/api.ts; no runtime import from the @devdigest/shared barrel.
verify:
  cd /Users/ihorka/Projects/_test-apps/dev-digest/client && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm typecheck
  cd /Users/ihorka/Projects/_test-apps/dev-digest/client && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm test
```

```
U6 — Intent module: repository, source resolver, service, routes, registration   agent: implementer-backend   wave: 2
depends_on: U1, U2, U4
owns (create/modify):
  server/src/modules/intent/repository.ts [new]
  server/src/modules/intent/source-resolver.ts [new]
  server/src/modules/intent/service.ts [new]
  server/src/modules/intent/routes.ts [new]
  server/src/modules/index.ts [edit]
  server/test/intent-routes.test.ts [new]
reads (do not edit): server/src/modules/conventions/{service,routes,repository}.ts (pattern), server/src/modules/settings/feature-models.ts, server/src/platform/{container,contained-read,run-logger,errors,safe-fetch,single-flight}.ts, server/src/modules/_shared/{context,schemas}.ts, server/src/modules/intent/{constants,helpers,links.domain}.ts, server/src/db/schema/{reviews,pulls}.ts
provides / consumes:
  IntentRepository(db): getPullForIntent(ws, prId) → {id, repoId, number, title, body, branch, headSha, owner, name, clonePath}|undefined (join pull_requests+repos, scoped by workspace); listFiles(prId) → {path, additions, deletions, patch}[]; listCommitMessages(prId) → string[]; get(prId) → (PrIntentRecord & {input_hash: string|null})|undefined; upsert(prId, rec).
  resolveIntentSources(deps:{github:()=>Promise<GitHubClient>; cloneRoot:string|null; fetchText:typeof fetchPublicText}, input:{repo:RepoRef; headSha; title; body; branch; commits:string[]; files; issueLinks:IssueLink[]; docLinks:DocLink[]}): Promise<ResolvedSource[]> (statuses per D6–D8; GitHub ConfigError → not_fetched; 404 → not_found).
  IntentService(container): get(ws, prId, log: PinoLike): Promise<PrIntentResponse>; regenerate(ws, prId, log): Promise<PrIntentResponse>; getForReview(ws, prId, log): Promise<IntentForReview> (never throws). Export type IntentForReview = {intent: PrIntentRecord|null; specs: string[]; specsRead: string[]; cache: 'hit'|'miss'|'none'; logLines: string[]; error: {code: string; message: string}|null}.
  Routes: GET /pulls/:id/intent (rateLimit INTENT_GET_RATE_LIMIT), POST /pulls/:id/intent/regenerate (INTENT_REGENERATE_RATE_LIMIT); both → PrIntentResponse; 404 NotFoundError.
skills: security, zod
steps:
  1. repository.ts (Drizzle; maps the row to PrIntentRecord, generated_at ISO).
  2. source-resolver.ts: build title/description/branch/commits/files sources (via 'db'), then issues (getIssue), repo docs (getFileContent at headSha → contentFromAddedPatch → readContainedFile(cloneRoot)), external docs (fetchPublicText with allowLoopbackUrls:false, MAX_DOC_BYTES, DOC_FETCH_TIMEOUT_MS; htmlToText when the content type is html); refs via redactUrl; applyBudget. container.github() is called lazily, only when links exist.
  3. service.ts: module-level `const inflight = new SingleFlight<string, PrIntentResponse>()`; compute per Design → Core; resolveFeatureModel(container, ws, 'review_intent'); container.llm(provider) (ConfigError → no_model_key); completeStructured({schema: IntentExtraction, schemaName: INTENT_SCHEMA_NAME, …INTENT_LLM, sessionId}); applyIntentGate; upsert with model/provider/tokens/cost/cost_estimated/generated_at/input_hash/sources; pino log per D16 (no text bodies); failure → cached-stale or missing + error.
  4. getForReview: load pull; parse links; resolve sources once; fresh cache → hit (no LLM) else compute with these sources; return specsForReview(sources) + logLines (summarizeSources, cost/timing or cached line, basis/confidence, or "intent unavailable — …; continuing without it").
  5. routes.ts: thin (getContext → one service call, pass req.log); register in modules/index.ts (one import + one entry `intent`).
  6. Minimal route test with app.inject + MockLLMProvider({structuredBySchema:{IntentExtraction:…}}) + mocked repository via vi.spyOn(IntentRepository.prototype, …): ready response shape; no_model_key → 200 with intent null + error.code.
done when:
  U6.1 server typecheck + unit tests pass; check-onion 0 new (routes import only service/_shared/constants; service imports no db/adapters).
  U6.2 the GET path does no network when the cache is fresh (asserted in intent-routes.test.ts: MockGitHubClient methods and llm.calls untouched).
  U6.3 an external URL from a PR body is never fetched over http or to loopback (allowLoopbackUrls:false is passed; covered by an assertion on the fetchText stub args).
verify:
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm typecheck
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm exec vitest run --exclude '**/*.it.test.ts'
  cd /Users/ihorka/Projects/_test-apps/dev-digest && $HOME/.nvm/versions/node/v24.22.2/bin/node .agents/skills/onion-architecture/scripts/check-onion.mjs
```

```
U7 — Seed the PR #482 intent row   agent: implementer-backend   wave: 2
depends_on: U1, U2
owns (create/modify): server/src/db/seed.ts [edit]
reads (do not edit): server/src/modules/intent/{helpers,links.domain}.ts, server/src/db/schema/reviews.ts, server/test/integration.it.test.ts (seed idempotency)
provides / consumes: consumes computeIntentInputHash, linkRefs. Provides the seeded pr_intent row:
  intent "Add rate limiting to public API endpoints to prevent abuse from unauthenticated clients."; in_scope ["Token-bucket rate limiter middleware","Apply the limiter to public API routes","Rate-limit settings in config"]; out_of_scope ["Authenticated / internal endpoints","Billing or Stripe integration changes"]; risk_areas [{label:"Public API surface",kind:"api"},{label:"Config & secrets",kind:"config"},{label:"Request latency",kind:"performance"}]; basis "stated"; confidence "high"; unexplained_files ["src/api/users.ts"]; sources [{kind:"title",ref:"title",status:"used",chars:41,via:"db"},{kind:"description",ref:"description",status:"used",chars:<body length>,via:"db"}]; model "seed"; provider null; cost_usd null; input_hash = computeIntentInputHash({title, body, branch, headSha, links: []}) using the SAME literals as the PR insert.
skills: —
steps:
  1. Hoist the PR title/body/branch/headSha literals into consts reused by the insert and the hash.
  2. After the PR is resolved (outside `if (!pr)`), insert the pr_intent row with onConflictDoNothing on pr_id.
  3. Keep the seed idempotent; no other seed changes.
done when:
  U7.1 server typecheck passes; check-onion 0 new.
  U7.2 integration.it.test.ts (seed twice) passes when Docker is available.
  U7.3 a GET /pulls/<seed pr>/intent against a freshly seeded DB returns state "fresh" without an LLM (checked in U11's IT suite; here reason it out with a unit assertion on the hash helper call if feasible).
verify:
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm typecheck
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm exec vitest run test/integration.it.test.ts --reporter=verbose
  cd /Users/ihorka/Projects/_test-apps/dev-digest && $HOME/.nvm/versions/node/v24.22.2/bin/node .agents/skills/onion-architecture/scripts/check-onion.mjs
```

```
U8 — Trace drawer Intent block + client feature-model default   agent: implementer-frontend   wave: 2
depends_on: U1
owns (create/modify):
  client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/_components/TraceBody/TraceBody.tsx [edit]
  client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/constants.ts [edit]
  client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/RunTraceDrawer.test.tsx [edit]
  client/messages/en/runs.json [edit]
  client/src/lib/feature-models.ts [edit]
reads (do not edit): client/src/vendor/shared/contracts/{trace,platform}.ts, client/src/app/settings/[section]/_components/SettingsView/_components/SettingsModels/SettingsModels.tsx
provides / consumes: consumes PromptAssembly.intent. Provides PROMPT_COLORS.intent, runs.json trace.prompt.intent = "PR intent — derived (dynamic)".
skills: —
steps:
  1. PROMPT_COLORS.intent = "var(--accent)" (or another existing token).
  2. TraceBody: render <PromptBlock label={t("trace.prompt.intent")} text={…intent} color={PROMPT_COLORS.intent}/> after System and before Skills, only when != null.
  3. runs.json: add trace.prompt.intent.
  4. feature-models.ts: review_intent → defaultProvider "openrouter", defaultModel "deepseek/deepseek-v4-flash", description identical to the shared registry (U1).
  5. RunTraceDrawer.test: one case with prompt_assembly.intent set shows the block label; the existing cases (no intent) still pass.
done when:
  U8.1 client typecheck + test pass.
  U8.2 feature-models.ts review_intent equals the shared FEATURE_MODELS entry (label, description, provider, model).
verify:
  cd /Users/ihorka/Projects/_test-apps/dev-digest/client && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm typecheck
  cd /Users/ihorka/Projects/_test-apps/dev-digest/client && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm test
```

```
U9 — Run pre-work: derive intent, feed prompt + trace; remove dead reviews intent repo   agent: implementer-backend   wave: 3
depends_on: U3, U6
owns (create/modify):
  server/src/modules/reviews/run-executor.ts [edit]
  server/src/modules/reviews/service.ts [edit]
  server/src/modules/reviews/repository.ts [edit]
  server/src/modules/reviews/repository/pull.repo.ts [edit]
  server/test/run-executor-intent.test.ts [new]
reads (do not edit): server/src/modules/intent/service.ts, server/src/platform/run-logger.ts, server/test/agent-skills.test.ts, server/test/reviews.it.test.ts
provides / consumes: consumes IntentService.getForReview / IntentForReview (U6), ReviewInput.intent (U3). Provides `export type IntentSource = Pick<IntentService,'getForReview'>`; ReviewRunExecutor constructor(container, repo, agents, agentSkills, intent?: IntentSource).
skills: —
steps:
  1. Executor: optional 5th constructor arg. In executeRuns, after "Diff ready", if this.intent: `const ctx = await runLog.step('Deriving PR intent', () => this.intent!.getForReview(workspaceId, pull.id, logger ?? noopLogger), {kind:'tool'})`, then `ctx.logLines.forEach((l) => runLog.info(l))`. Without an intent source: no step, prompt unchanged.
  2. Pass ctx into runOneAgent; in reviewPullRequest add `...(ctx?.intent ? { intent: ctx.intent } : {})` and `...(ctx && ctx.specs.length > 0 ? { specs: ctx.specs } : {})`; trace `specs_read: ctx?.specsRead ?? []`.
  3. reviews/service.ts: `new ReviewRunExecutor(container, this.repo, this.agents, new AgentsService(container), new IntentService(container))`.
  4. Delete upsertIntent/getIntent from repository.ts + pull.repo.ts (and the now-unused Intent import); update the repository.ts header comment (no longer owns pr_intent).
  5. Unit test run-executor-intent.test.ts (same scaffolding as agent-skills.test.ts): a stub IntentSource returning an intent + one spec → the user prompt contains "## PR intent (derived)" and the spec, trace.prompt_assembly.intent and specs_read are set, and the Live Log buffer contains "Deriving PR intent… / done"; a stub returning {intent:null, error} → the run still completes, no intent section, an info line "intent unavailable".
done when:
  U9.1 server typecheck + unit tests pass, incl. the unchanged agent-skills.test.ts.
  U9.2 reviews.it.test.ts passes (Docker) — the seeded intent is a cache hit, so no extra LLM call.
  U9.3 check-onion 0 new; no reviews file imports intent/repository.ts.
verify:
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm typecheck
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm exec vitest run --exclude '**/*.it.test.ts'
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm exec vitest run test/reviews.it.test.ts --reporter=verbose
  cd /Users/ihorka/Projects/_test-apps/dev-digest && $HOME/.nvm/versions/node/v24.22.2/bin/node .agents/skills/onion-architecture/scripts/check-onion.mjs
```

```
U10 — e2e: assert the Intent card on PR #482   agent: main   wave: 3
depends_on: U5, U7
owns (create/modify): e2e/specs/02-repo-pulls-detail.flow.json [edit]
reads (do not edit): e2e/AGENTS.md, e2e/README.md, client/messages/en/brief.json
provides / consumes: consumes the seeded intent (U7) and the card strings (U5).
skills: —
steps:
  1. After "PR title renders on the detail page": wait --text for the brief.json intent title (e.g. "Intent"), then wait --text "Add rate limiting to public API endpoints to prevent abuse", then wait --text for the "Stated" badge label and an in-scope item ("Token-bucket rate limiter middleware").
  2. Deterministic locators only, no chat.
done when:
  U10.1 ./scripts/e2e.sh passes (hermetic stack, no model key) incl. the new steps.
verify:
  cd /Users/ihorka/Projects/_test-apps/dev-digest && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false ./scripts/e2e.sh
```

```
U11 — Backend test backlog: intent integration + service edge cases   agent: test-writer-backend   wave: 4
depends_on: U4, U6, U7, U9
owns (create/modify):
  server/test/intent.it.test.ts [new]
  server/test/intent-service.test.ts [new]
  server/test/intent-source-resolver.test.ts [new]
reads (do not edit): server/src/modules/intent/**, server/src/adapters/mocks.ts, server/test/helpers/pg.ts, server/test/conventions.it.test.ts (pattern)
provides / consumes: —
skills: security
steps:
  1. intent.it.test.ts (real Postgres, buildApp with overrides: llm.openrouter = MockLLMProvider({structuredBySchema:{IntentExtraction:…}}), github = MockGitHubClient({files:{'specs/x.md':'…'}}), explicit secrets mock so no real keys leak in):
     seeded PR → GET fresh, 0 LLM calls; edit the PR body → GET recomputes (1 call), sources include the repo_doc used; second GET → cache hit; regenerate → forced call; other-workspace PR id → 404; no openrouter override + empty secrets → 200 {intent: seeded or null, error.code 'no_model_key'} on a fresh unseeded PR; 6th regenerate within a minute → 429 only if rate limiting is on in the test env (else skip with a comment).
  2. intent-service.test.ts: the gate end-to-end through the service (inferred when the body is empty; failed linked doc caps to medium); single-flight (two concurrent get() → 1 LLM call); LLM throws → stale record returned with error; getForReview never throws and returns logLines.
  3. intent-source-resolver.test.ts: issue 404 → not_found; GitHub ConfigError → not_fetched; repo doc via getFileContent → used/github; null → added-patch fallback → used/patch; → clone fallback (temp dir) → used/clone with a note; external SafeFetchError 'http_status' 403 → not_fetched, 'fetch_failed' → error; over-budget → truncated + marker; refs are redacted.
done when:
  U11.1 all three files pass; the IT shows ✓ (not skipped) with --reporter=verbose on Colima.
  U11.2 no test reaches the real network (MockGitHubClient + stubbed fetchText / global fetch).
verify:
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm exec vitest run test/intent-service.test.ts test/intent-source-resolver.test.ts
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm exec vitest run test/intent.it.test.ts --reporter=verbose
```

```
U12 — Frontend test backlog: card parts, hooks, trace body   agent: test-writer-frontend   wave: 4
depends_on: U5, U8
owns (create/modify):
  client/src/lib/hooks/intent.test.ts [new]
  client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/IntentCard/_components/IntentSources/IntentSources.test.tsx [new]
  client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/IntentCard/_components/IntentFooter/IntentFooter.test.tsx [new]
  client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/_components/TraceBody/TraceBody.test.tsx [new]
reads (do not edit): the U5/U8 components, client/messages/en/{brief,runs}.json, client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/RunTraceDrawer.test.tsx (intl pattern)
provides / consumes: —
skills: —
steps:
  1. hooks: useIntent hits /pulls/:id/intent (fetch mocked), disabled with prId null; useRegenerateIntent POSTs and writes the cache for intentKeys.detail.
  2. IntentSources: status icons/labels per status, the not_fetched external URL shown, the collapsed count, expand toggle (aria-expanded).
  3. IntentFooter: model, estimated cost marker, relative time, Regenerate disabled + "Regenerating…" while pending.
  4. TraceBody: the intent block shows only when assembly.intent is set, in order after System.
done when:
  U12.1 client test passes; queries by role/text only.
verify:
  cd /Users/ihorka/Projects/_test-apps/dev-digest/client && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm test
```

```
U13 — Documentation   agent: doc-writer   wave: 5
depends_on: U1–U12 (after architecture-reviewer + plan-verifier are green)
owns (create/modify):
  server/src/modules/intent/README.md [new]
  server/README.md [edit]
  client/README.md [edit]
  reviewer-core/README.md [edit]
  README.md [edit]
  e2e/README.md [edit]
  TESTING.md [edit]
reads (do not edit): specs/m3-intent-layer.md, server/src/modules/intent/**, reviewer-core/src/prompt.ts, docs/agent-prompts/README.md
provides / consumes: —
skills: —
steps:
  1. intent/README.md: pipeline (Mermaid: PR → links → resolver → model → gate → pr_intent → card / review prompt), source statuses, limits, cache key (D2), logging fields.
  2. server/README.md: API map (+2 routes), "Review context (non-obvious)": the intent slot + specs, the SSRF fetcher in platform.
  3. client/README.md route map: the Overview tab now calls GET /pulls/:id/intent and POST …/regenerate.
  4. reviewer-core/README.md: Public API renderIntentBlock, ReviewInput.intent.
  5. README.md: day-1 bullet + Roadmap M3 Intent layer status; e2e/README.md coverage (flow 02 asserts the intent card); TESTING.md suite map mentions the intent IT suite.
done when:
  U13.1 every route, function and path cited exists in code; no edits to AGENTS.md, INSIGHTS.md, docs/agent-prompts/*.
verify: cd /Users/ihorka/Projects/_test-apps/dev-digest && git diff --stat -- '*.md'
```

### Waves

| Wave | Units (agent), run in parallel | Why this order |
|---|---|---|
| 0 | U1 (implementer-backend) | Contracts (both copies), schema/migration and GitHub port are hotspots that every later unit uses |
| 1 | U2 (backend), U3 (backend), U4 (backend), U5 (frontend) | U2/U3/U4 need only U1's types and own separate files; U5 needs only U1's types (API mocked in tests) |
| 2 | U6 (backend), U7 (backend), U8 (frontend) | U6 needs U2 (domain) + U4 (fetcher, single-flight); U7 needs U2's hash helper; U8 needs only U1 (kept out of wave 1 for the ≤4 cap) |
| 3 | U9 (backend), U10 (main) | U9 wires U3 + U6 into the executor; U10 needs the U5 card + U7 seed |
| 4 | U11 (test-writer-backend), U12 (test-writer-frontend) | Integration and edge-case suites over the finished code; only new test files |
| — | architecture-reviewer (diff) + plan-verifier (saved plan) | Every FAIL fixed before docs |
| 5 | U13 (doc-writer) | Docs describe verified behaviour |

No file is owned by two units in the same wave. `client/messages/en/brief.json` belongs to U5 and `runs.json` to U8. `modules/index.ts` belongs to U6. The `vendor/shared` copies and the schema belong to U1.

### Test plan
- **reviewer-core:** `prompt.test.ts` (order, wrapping, escape, byte-identical without intent); `run.test.ts` (intent reaches the LLM messages, `assembly.intent`). Units: U3.
- **server-unit:**
  - `intent-links.test.ts`, `intent-helpers.test.ts` (U2);
  - `safe-fetch.test.ts` (U4);
  - `github-file-content.test.ts` (U1);
  - `intent-routes.test.ts` (U6);
  - `run-executor-intent.test.ts` (U9);
  - `intent-service.test.ts`, `intent-source-resolver.test.ts` (U11);
  - existing `agent-skills.test.ts`, `skills-*.test.ts` unchanged and green.
- **server-integration:** `intent.it.test.ts` (U11); `reviews.it.test.ts` and `integration.it.test.ts` stay green (U7, U9).
- **client:** `IntentCard.test.tsx`, `helpers.test.ts` (U5); `RunTraceDrawer.test.tsx` (U8); `intent.test.ts`, `IntentSources.test.tsx`, `IntentFooter.test.tsx`, `TraceBody.test.tsx` (U12).
- **e2e:** flow 02 asserts the seeded intent card (U10).

Final full check (repo root):
```
cd /Users/ihorka/Projects/_test-apps/dev-digest/server && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm typecheck
cd /Users/ihorka/Projects/_test-apps/dev-digest/server && DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm test
cd /Users/ihorka/Projects/_test-apps/dev-digest/reviewer-core && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH $HOME/.nvm/versions/node/v24.22.2/bin/npm run typecheck && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH $HOME/.nvm/versions/node/v24.22.2/bin/npm test
cd /Users/ihorka/Projects/_test-apps/dev-digest/client && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm typecheck && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false $HOME/.nvm/versions/node/v24.22.2/bin/pnpm test
cd /Users/ihorka/Projects/_test-apps/dev-digest && $HOME/.nvm/versions/node/v24.22.2/bin/node .agents/skills/onion-architecture/scripts/check-onion.mjs && bash scripts/check-shared-sync.sh
cd /Users/ihorka/Projects/_test-apps/dev-digest && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false ./scripts/e2e.sh
```

### Acceptance criteria
- [ ] AC1 (P1) Opening a PR's Overview shows an Intent card: a quoted one-sentence intent, In scope / Out of scope columns and Risk-area chips.
- [ ] AC2 (P1) The intent comes from one structured call to the `review_intent` feature model (default `openrouter` / `deepseek/deepseek-v4-flash`). Changing it in Settings → Models changes the model used on the next compute.
- [ ] AC3 (P1) A linked plan or spec (relative path or same-repo blob URL) is read at the PR head and appears in Sources as `used` or `truncated`. Every detected link appears in Sources with a status. If any linked doc or issue fails, confidence is at most medium and the card says so.
- [ ] AC4 (P1) With no description, issue or doc text, basis is `Inferred` and confidence is at most medium (`low` when the body is empty and no source was used). The card shows the badge.
- [ ] AC5 (P1) Every review run after M3 has a `## PR intent (derived)` section, wrapped untrusted, in the prompt when an intent is available. Resolved specs land in Project context and in the trace's `specs_read`. If deriving the intent fails, the run still completes and the Live Log says why.
- [ ] AC6 (P1) Logging: the Live Log shows "Deriving PR intent… done (Nms)", the sources summary, model/tokens/cost or "cached", and basis/confidence. Pino has one structured line per compute or cache hit with prId, model, source statuses, tokens, cost, duration and cache. No body or doc text and no secrets.
- [ ] AC7 (P1) The cache works: a second GET with unchanged title, body, branch, head and links makes no LLM call; a body edit or new head recomputes; Regenerate forces a recompute (5/min cap).
- [ ] AC8 (P1) `INJECTION_GUARD` and `simple-git.ts` are unchanged; the `pr_intent` migration is generated, not hand-written, and not applied without the user's OK.
- [ ] AC9 (P2) External plan/spec URLs are fetched only over https to public hosts, within size and time caps. Auth-walled ones show `not fetched`. Logged and stored refs drop query strings.
- [ ] AC10 (P2) Card states: loading skeleton, unavailable with Generate and Settings links, load error with Retry, stale banner, "Updating…" while regenerating. All strings come through next-intl.
- [ ] AC11 (P2) The footer shows model · cost (estimated marker) · generated time · Regenerate; Sources list with status icons; the drift hint lists changed files the intent does not explain.
- [ ] AC12 (P2) The trace drawer shows a "PR intent (derived)" prompt block when present.
- [ ] AC13 (P2) The seeded PR #482 shows the intent with no LLM; e2e flow 02 asserts it.
- [ ] AC14 (P2) Test suites per the Test plan are green; check-onion shows 0 new violations; shared contracts in sync.
- [ ] AC15 (P3) After a review run finishes, the Overview card refreshes (query invalidated).
- [ ] AC16 (P3) Docs updated (module README, server/client/reviewer-core READMEs, root roadmap, e2e, TESTING).

### Risks & mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Fetching URLs chosen by an untrusted PR author: new outbound SSRF surface | Server hits internal services, or the request leaks that a review ran | `allowLoopbackUrls:false`, https only, public-IP check on every redirect hop, 10 s timeout, 256 KB cap, text only, ≤5 links; Q2 asks whether external fetch should be opt-in |
| Seeded `input_hash` not equal to the service hash | e2e tries to recompute, shows "unavailable" and fails | Seed uses the same `computeIntentInputHash`; U11 IT asserts the seed GET is fresh with 0 LLM calls |
| `agent-skills.test.ts` reads the first `completeStructured` call | An intent call first would break the test | Executor intent source is optional; the test does not pass one (D1) |
| Integration tests pick up real keys from the secrets file | Real OpenRouter/GitHub calls in CI or locally | New IT passes explicit secrets/llm/github overrides; existing reviews IT hits the seeded cache |
| Sync GET compute on page view (LLM latency 2–10 s, cost per PR opened) | Slow card; small spend | Separate query with skeleton; cache + single-flight; cheap default; Q5 |
| `getContent` at head SHA for fork PRs may 404 | Spec not read | Fallbacks: added-file patch, then clone (noted as default branch); status recorded; confidence capped |
| deepseek-v4-flash language drift / weak schema adherence | Non-English or poor intent | English rule in the system prompt, strict schema, code gate, low temperature; Q1 offers alternatives |
| Prompt-size growth (intent + 24k specs per agent) | Higher review tokens and cost | Budget caps; specs only from used/truncated linked docs; empty when no links |
| Moving the fetcher regresses skills URL import | Skills import breaks | Same codes, messages and statuses mapped back; existing skills tests must stay green (U4.1) |
| Dev DB not migrated | `/intent` 500s locally (missing columns) | Report the migration in the hand-off; user runs `pnpm db:migrate` after approving (Q3) |

### Open questions
- **Q1 (user):** default cheap model for `review_intent`. The plan uses `deepseek/deepseek-v4-flash` (repo default, about $0.0015/run, known language drift). Alternatives: `deepseek/deepseek-v4-pro` or `anthropic/claude-haiku-4.5` (`docs/agent-prompts/choosing-a-model.md:33-37`).
- **Q2 (user, security):** keep external http(s) plan/spec fetching on by default (as planned, with the D7 fence), or put it behind a Settings toggle? Fetching URLs from untrusted PR text is a new outbound capability.
- **Q3 (user):** OK to apply the generated `pr_intent` migration to the dev DB (`pnpm db:migrate`) after wave 0?
- **Q4 (user):** should the intent LLM cost count toward the PR's total cost in the PR list? The plan says no; it is shown on the card only.
- **Q5 (user):** compute automatically on the first Overview view (as planned), or only from Generate and run pre-work to avoid spending on PRs that are just browsed?

### Sources read
- /Users/ihorka/Projects/_test-apps/dev-digest/AGENTS.md, AGENTS.local.md (via context), CLAUDE.md
- /Users/ihorka/Projects/_test-apps/dev-digest/specs/README.md, specs/hw2-conventions-extractor.md
- /Users/ihorka/Projects/_test-apps/dev-digest/server/AGENTS.md, server/INSIGHTS.md, client/AGENTS.md, client/INSIGHTS.md, reviewer-core/AGENTS.md, reviewer-core/INSIGHTS.md, e2e/AGENTS.md, e2e/INSIGHTS.md, TESTING.md
- /Users/ihorka/Projects/_test-apps/dev-digest/.agents/skills/pr-self-review/routing.json, .agents/skills/onion-architecture/scripts/check-onion.mjs, .agents/agents/doc-writer.md (grep)
- /Users/ihorka/Projects/_test-apps/dev-digest/server/src/db/schema/reviews.ts, server/src/db/schema/runs.ts (grep), server/src/db/seed.ts, server/src/db/migrations/ (listing, 0014 latest)
- /Users/ihorka/Projects/_test-apps/dev-digest/server/src/modules/reviews/{repository.ts (grep), repository/pull.repo.ts, run-executor.ts, service.ts}
- /Users/ihorka/Projects/_test-apps/dev-digest/server/src/modules/conventions/{service.ts, routes.ts, constants.ts (grep)}
- /Users/ihorka/Projects/_test-apps/dev-digest/server/src/modules/settings/feature-models.ts, server/src/modules/index.ts, server/src/modules/pulls/routes.ts:215-335
- /Users/ihorka/Projects/_test-apps/dev-digest/server/src/modules/skills/{url-import.ts, url.domain.ts, constants.ts (grep)}
- /Users/ihorka/Projects/_test-apps/dev-digest/server/src/platform/{contained-read.ts, run-logger.ts, container.ts}, platform/ listing
- /Users/ihorka/Projects/_test-apps/dev-digest/server/src/adapters/github/octokit.ts, server/src/adapters/mocks.ts:40-254
- /Users/ihorka/Projects/_test-apps/dev-digest/server/src/vendor/shared/{adapters.ts, contracts/brief.ts, contracts/review-api.ts, contracts/trace.ts, contracts/platform.ts}
- /Users/ihorka/Projects/_test-apps/dev-digest/server/test/{agent-skills.test.ts:100-175, reviews.it.test.ts:105-134}, grep over server/test (calls, gpt-4.1, seed), server/package.json (grep)
- /Users/ihorka/Projects/_test-apps/dev-digest/reviewer-core/src/{prompt.ts, review/run.ts:1-220, index.ts}, reviewer-core/test listing
- /Users/ihorka/Projects/_test-apps/dev-digest/docs/agent-prompts/README.md, docs/agent-prompts/choosing-a-model.md (grep)
- /Users/ihorka/Projects/_test-apps/dev-digest/client/src/app/repos/[repoId]/pulls/[number]/{page.tsx, _components/OverviewTab/OverviewTab.tsx, _components/RunTraceDrawer/constants.ts, _components/RunTraceDrawer/_components/TraceBody/TraceBody.tsx, _components/RunTraceDrawer/RunTraceDrawer.test.tsx:1-50}
- /Users/ihorka/Projects/_test-apps/dev-digest/client/messages/en/{brief.json, runs.json:50-69}, client/src/i18n/request.ts (grep), client/src/lib/{feature-models.ts, api.ts (grep), hooks/index.ts, hooks/conventions.ts, hooks/core.ts (grep)}, client/src/test/setup.ts
- /Users/ihorka/Projects/_test-apps/dev-digest/client/src/app/settings/[section]/_components/SettingsView/{constants.ts, _components/SettingsModels/SettingsModels.tsx}, client/src/vendor/ui (grep for primitives)
- /Users/ihorka/Projects/_test-apps/dev-digest/e2e/specs/02-repo-pulls-detail.flow.json, scripts/check-shared-sync.sh

### Answers to open questions (main session, 2026-12-10)
- **Q1** → `openrouter` / `deepseek/deepseek-v4-flash` (repo cheap default); the English rule in the intent prompt and the code gate mitigate drift. Switchable in Settings → Models.
- **Q2** → external https plan/spec fetching ON by default, behind the D7 fence (https only, public IPs, caps). A Settings toggle is a follow-up if needed.
- **Q3** → the migration is generated but NOT applied to the dev DB; the user applies it (`pnpm db:migrate`) after approving.
- **Q4** → no; intent cost is shown on the card and logged, not added to the PR total.
- **Q5** → compute on first Overview view (the card is the point of the feature); cached afterwards.

### Implementation notes / deviations (recorded after plan-verifier, 2026-12-10)
- **D1:** the executor-facing type is `IntentProvider = Pick<IntentService, 'getForReview'>` (`server/src/modules/reviews/run-executor.ts`). The plan's name `IntentSource` would shadow the shared contract type `IntentSource` (the source record).
- **D10:** `IntentExtraction` is lenient (arrays up to 2× the cap, no string maxLength). Strict json_schema cannot express every cap, and a schema failure wastes the call. `applyIntentGate` enforces the real caps (300 chars, 6, 6, 6, 50).
- **U4 step 1:** the address helpers stay in `modules/skills/url.domain.ts`, and `platform/url-guard.ts` re-exports them. check-onion forbids a `*.domain.ts` file from importing `platform/`. architecture-reviewer found no rule violation (platform → domain points inward). A module-neutral pure home is a possible later cleanup.
- **U7:** the seed literals follow the draft UI wording:
  - intent "Protect public endpoints from abuse by adding per-key rate limiting.";
  - in scope: token bucket / 429 + Retry-After / per-key config;
  - out of scope: auth changes / billing;
  - risks: auth / dependency `ioredis` / performance;
  - sources: one `description` entry.

  The hash mechanism is unchanged.
- **U9.2:** `server/test/reviews.it.test.ts` builds its own PRs (body `Closes #471`), so the "seeded cache hit" premise did not hold. The intent pre-work reached the real `~/.devdigest/secrets.json`, GitHub and OpenRouter and timed out. U11 made its `appWith` hermetic with an empty `MockSecretsProvider` and a `MockGitHubClient`. No assertions changed.
- **U10:** the flow waits for the seeded quote, "Stated", "Token-bucket rate limiter middleware" and "New dependency: ioredis", not the "Intent" title. Locally `scripts/e2e.sh` reaches "migrations applied" and "seeded" on the hermetic DB, which proves 0015 and the seed. The flows themselves need `e2e/node_modules` and `agent-browser`, which this machine cannot install, so they run in CI.
- **D19 / AC7:** the 429 caps cannot be tested under `NODE_ENV=test`, because `@fastify/rate-limit` is not registered there. They are configured in `intent/routes.ts`.
- **D19 / caps, found in manual testing (2026-12-10):** on a 125-file PR the model filled `unexplained_files` with dozens of paths, hit `maxTokens 800` (`finish_reason: length`), and returned cut-off JSON; both attempts failed with "structured output failed schema validation". Fix: `maxTokens` 800 → 4000 (the model ignores the 15-file ask at times; 4000 covers the 200 listed paths); `MAX_UNEXPLAINED_FILES` 50 → 15; the prompt asks for at most 15 surprising files and excludes supporting tests/docs/config; the model schema has no cap on that list (the gate trims it); `INTENT_PROMPT_VERSION` 1 → 2 so cached intents recompute.
- **U7, found in CI (2026-12-10):** the e2e job failed at `db:seed` with `Cannot find package 'openai'`: seed imported `computeIntentInputHash` from `intent/helpers.ts`, which imports `wrapUntrusted` from reviewer-core, whose deps are installed only after seeding. The cache key moved to the pure `intent/input-hash.domain.ts` (re-exported from helpers); seed imports it from there.
