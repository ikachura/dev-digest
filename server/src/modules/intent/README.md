# `intent` — why does this PR exist? (M3)

The intent layer works out what a PR is meant to do before it is reviewed. It
reads the PR's own data and the issues/plans/specs linked from its description,
makes **one** structured call to the cheap `review_intent` feature model, caps the
answer with a code gate and caches it in `pr_intent`. The result is shown on the
PR **Overview** tab (`IntentCard`) and goes into every review prompt as
`## PR intent (derived)`; the text of the linked docs goes into the prompt's
`## Project context` section, after the documents attached to the agent and its skills
([`project-context`](../project-context/README.md)).

Rationale and decisions: [`specs/m3-intent-layer.md`](../../../../specs/m3-intent-layer.md).

| File | Role |
|---|---|
| `routes.ts` | `GET /pulls/:id/intent`, `POST /pulls/:id/intent/regenerate` (thin) |
| `service.ts` | `IntentService`: `get` / `regenerate` / `getForReview`, single-flight compute, pino lines |
| `source-resolver.ts` | turns DB data + detected links into sources with a status and text |
| `links.domain.ts` | pure parsing of issue and doc links in the PR body; `redactUrl` |
| `helpers.ts` | pure: model schema `IntentExtraction`, budget, prompt builder, `applyIntentGate`, cache key, Live Log summary, review `specs` |
| `repository.ts` | the only owner of `pr_intent`; workspace scoping through `pull_requests` |
| `constants.ts` | limits, rate limits, error codes, LLM settings, system prompt |

## Overview card flow

The intent is computed lazily: on the first `GET` after the PR's inputs change,
not on import or sync. Opening the PR detail page mounts the Overview tab, whose
`IntentCard` calls `useIntent` (`client/src/lib/hooks/intent.ts`).

```mermaid
sequenceDiagram
  participant Card as IntentCard (Overview tab)
  participant Route as intent/routes.ts
  participant Svc as IntentService
  participant Repo as IntentRepository
  participant Res as source-resolver.ts
  participant Ext as GitHub · clone · safe-fetch
  participant LLM as review_intent model

  Card->>Route: GET /pulls/:id/intent
  Route->>Svc: get(workspaceId, prId)
  Svc->>Repo: PR + files + commits + cached row (DB only)
  Note over Svc: parse links → computeIntentInputHash
  alt cached input_hash matches
    Svc-->>Card: 200 {intent, state: fresh} (no network)
  else missing or changed (single-flight per PR)
    Note over Svc: resolve feature model + API key first<br/>no key → {error: no_model_key}, zero outbound calls
    Svc->>Res: resolveIntentSources
    Res->>Ext: issues, repo docs at head, external https docs (concurrent, one 20 s deadline)
    Ext-->>Res: text or failure → status per source
    Svc->>LLM: completeStructured(IntentExtraction)
    LLM-->>Svc: intent, scope, risks, basis, confidence
    Note over Svc: applyIntentGate (caps basis / confidence)
    Svc->>Repo: upsert pr_intent (+ input_hash, model, cost)
    Svc-->>Card: 200 {intent, state: fresh}
  end
  Note over Card,Svc: failure → 200 {cached, state: stale, error} or {intent: null, state: missing, error}
```

**Regenerate** (`POST …/regenerate`) skips the cache check and always computes.
The client writes the response straight into the query cache; after a review
batch finishes, the PR page invalidates `intentKeys.detail(prId)` so the card
picks up an intent derived by run pre-work.

## Review run flow

`ReviewRunExecutor` (`modules/reviews/run-executor.ts`) derives the intent once
per batch, right after the diff is loaded, and passes it to every agent.

```mermaid
flowchart TD
  DIFF["Loading PR diff"] --> STEP["Deriving PR intent<br/>IntentService.getForReview"]
  STEP --> RES["resolve sources once<br/>(needed for specs even on a cache hit)"]
  RES --> HIT{"cached input_hash<br/>matches?"}
  HIT -->|"yes"| CTX["IntentForReview<br/>intent · specs · specsRead · specPaths · logLines"]
  HIT -->|"no"| COMP["compute with these sources<br/>(1 LLM call, upsert)"]
  COMP --> CTX
  CTX -->|"per agent"| ASM["assemblePrompt (reviewer-core)"]
  subgraph ORDER["user message order"]
    direction TB
    T["task"] --> D["## PR description"] --> I["## PR intent (derived)"] --> S["## Skills / rules"] --> M["## Relevant memory"] --> RM["## Repo skeleton"] --> PC["## Project context<br/>attached docs, then PR-linked specs"] --> CA["## Callers of changed symbols"] --> DF["## Diff to review"]
  end
  ASM --> ORDER
  ORDER --> AG["agent LLM call → grounded findings<br/>trace: prompt_assembly.intent · specs_read"]
```

- `getForReview` never throws. On any failure it returns `intent: null` with an
  `intent unavailable — <reason>; continuing without it` line, and the run goes
  on with the pre-M3 prompt. Without an intent provider (e.g. tests that build
  the executor with 4 arguments) there is no step at all.
- `specPaths` runs parallel to `specsRead`: the repository path of a `repo_doc` source, `null`
  for any other. The executor uses it to leave out a PR-linked version of an attached document
  that was included; `specs_read` lists attached paths first, then PR-linked refs.
- The intent block and every resolved doc are wrapped with `wrapUntrusted`
  (`pr-intent`, `spec-<i>`); `INJECTION_GUARD` already names "derived intent/scope".
- The intent's own LLM cost is shown on the card and logged; it is not added to
  the agent run's or the PR's cost.

## Context sources

Every source becomes an `IntentSource` record `{kind, ref, status, chars, via?, note?}`
(`server/src/vendor/shared/contracts/brief.ts`). Records are stored in
`pr_intent.sources` and shown in the card's Sources list; the text itself never
leaves the server.

| Kind | Where it comes from | `via` |
|---|---|---|
| `title`, `branch`, `description` | the PR row (empty body → `description` is `not_found`) | `db` |
| `commits`, `files` | `pr_commits`, `pr_files` (only when non-empty) | `db` |
| `issue` | same-repo `#N` after a keyword (`close[sd]`, `fix(es/ed)`, `resolve[sd]`, `ref(s)`, `part of`, `see`, `related to`), `owner/repo#N`, `github.com/<owner>/<repo>/issues/N`; read with `GitHubClient.getIssue` | `github` |
| `repo_doc` | a relative path or same-repo `github.com/…/blob/<ref>/<path>` ending `.md`, `.markdown` or `.txt`; read at the PR head with `getFileContent`, then from the PR patch when the file was added in the PR, then from the local clone | `github` · `patch` · `clone` |
| `external_doc` | other http(s) URLs that look like a doc (doc extension, a known docs host such as `docs.google.com` / `notion.so` / `atlassian.net` / `linear.app`, or a plan/spec/design/rfc/adr/prd word in the path or link text); other-repo GitHub blobs are rewritten to `raw.githubusercontent.com` | `http` |

Links inside code blocks and inline code are ignored. Paths with `..`, absolute
paths, backslashes and control characters are rejected.

| Status | Meaning |
|---|---|
| `used` | text read in full |
| `truncated` | text cut at a limit (`[truncated]` marker), or dropped because the total budget ran out (`chars: 0`, note) |
| `not_found` | issue 404/410, file not at the head / not in the patch / not in the clone, empty document, empty PR body |
| `not_fetched` | no GitHub token; external URL refused by the fence, 401/403, or redirected to a sign-in page |
| `error` | any other GitHub or fetch failure |

A `clone` read carries the note "read from the local clone (default branch) —
may be older than the PR".

### Limits (`constants.ts`)

| Limit | Value |
|---|---|
| Linked issues / linked docs per PR | 3 / 5 (deduped, in order of appearance) |
| Text per source / all sources | 8,000 / 24,000 chars |
| Whole user message to the intent model | 32,000 chars |
| Doc size / external fetch timeout | 262,144 bytes / 10 s per URL (all hops + body) |
| Resolving all linked sources | concurrent, one 20 s deadline (`RESOLVE_DEADLINE_MS`); a link still pending → `error`, note "timed out" |
| Commit messages in the prompt | 30 (first line, 200 chars each, 2,000-char block) |
| Changed files in the prompt | 200 (4,000-char block) |
| Model output after the gate | intent 300 chars; in/out of scope 6 each; risk areas 6; unexplained files 15 (the schema has no cap on that list) |
| LLM call | `temperature 0.1`, `maxTokens 4000`, `timeoutMs 30000`, `maxRetries 1`, session `<owner>/<repo>#<n>:intent` |

## The code gate

`applyIntentGate` (`helpers.ts`) runs on every model answer, in order:

1. no description and no read issue/doc → basis `inferred`;
2. `inferred` → confidence at most `medium`;
3. any linked issue or doc that was not read (`not_found`, `not_fetched`, `error`) → at most `medium`;
4. empty body and no read issue/doc → confidence `low`;
5. `unexplained_files` kept only when they are real changed paths;
6. strings trimmed, duplicates and empty items dropped, the output caps applied.

The model schema `IntentExtraction` is deliberately lenient (arrays up to 2× the
caps, no string max length) so a slightly long answer does not waste the call;
the gate enforces the real caps.

## Security fence for external URLs

Links in a PR description are chosen by the PR author, so external docs go
through `fetchPublicText` (`server/src/platform/safe-fetch.ts`) with
`allowLoopbackUrls: false`:

- https only; credentials in the URL refused; no `localhost` / loopback hosts;
- every resolved address of every hop must be public (private, link-local /
  metadata, CGNAT and reserved ranges refused; rules in `platform/url-guard.ts`,
  which re-exports them from `modules/skills/url.domain.ts`);
- redirects followed by hand (at most 3), each hop re-checked;
- one 10 s deadline per URL covering DNS lookups, every hop and the body
  (joined with the resolver's overall deadline); unread redirect / non-2xx /
  binary bodies are cancelled;
- 256 KB cap, text only (binary content types and NUL bytes
  refused); HTML is converted to plain text in code (`htmlToText`);
- stored and logged refs keep only origin + path (`redactUrl`): query strings and
  fragments may carry tokens. Error messages carry the host at most.

Known gap (documented in `safe-fetch.ts`): the DNS answer is checked before the
request, not pinned to it. The skills URL import uses the same fetcher with
`allowLoopbackUrls: true` (the URL is the local user's own).

## API

Both routes are workspace scoped through the PR (`getContext`), take a UUID `:id`
and return HTTP 200 with `PrIntentResponse`
(`server/src/vendor/shared/contracts/review-api.ts`):

```ts
{ intent: PrIntentRecord | null, state: 'fresh' | 'stale' | 'missing', error: { code, message } | null }
```

| Route | Behaviour | Errors |
|---|---|---|
| `GET /pulls/:id/intent` | fresh cache → cached record, no network; otherwise compute (single-flight) | 404 PR not in workspace · 422 bad UUID · 429 over 60/min |
| `POST /pulls/:id/intent/regenerate` | forced compute | 404 · 422 · 429 over 5/min |

| `state` | `intent` | When |
|---|---|---|
| `fresh` | record | cache hit, or a compute that just succeeded |
| `stale` | the cached record | the compute failed but an older row exists; `error` says why |
| `missing` | `null` | the compute failed and nothing is cached |

| `error.code` | Cause |
|---|---|
| `no_model_key` | `container.llm(provider)` threw `ConfigError` (no key for the chosen `review_intent` provider) |
| `llm_failed` | anything else in the compute (source resolution, model call, upsert) |
| `pr_not_found` | only in run pre-work (`getForReview`); the routes answer 404 instead |

`PrIntentRecord` = `Intent` (`intent`, `in_scope`, `out_of_scope`, `basis`,
`confidence`, `risk_areas`, `unexplained_files`, `sources`) + `pr_id`, `model`,
`provider`, `tokens_in`, `tokens_out`, `cost_usd`, `cost_estimated`,
`generated_at`. The internal `input_hash` is not returned. The 429 caps are not
active under `NODE_ENV=test` (`@fastify/rate-limit` is not registered there).

The model is the `review_intent` feature model (Settings → Models), default
`openrouter` / `deepseek/deepseek-v4-flash`.

## Cache and invalidation

`input_hash` = sha256 over `INTENT_PROMPT_VERSION`, title, body, branch, head SHA
and the sorted detected link refs (`computeIntentInputHash`). It uses DB data only,
so a `GET` never fetches anything to check freshness.

- A PR sync that changes the title, body, branch or head SHA, or adds/removes a
  link, makes the next `GET` (or review run) recompute.
- A linked doc or issue that changes **without** the PR changing does not; click
  **Regenerate**.
- Bump `INTENT_PROMPT_VERSION` when the prompt or the gate changes meaningfully:
  every cached row becomes stale.
- Concurrent computes for one PR (card + review run) share one in-flight promise
  (`platform/single-flight.ts`, one module-level instance).
- The seed writes a `pr_intent` row for PR #482 (`model: 'seed'`) with the hash
  of the seeded PR literals, so the demo card shows with no model key.

## Logging

**Live Log** (run pre-work, `run-executor.ts` `deriveIntent`), one step plus info lines:

```text
Deriving PR intent…
Deriving PR intent done (812ms)
Sources (5): title used (38 chars) · description used (412 chars) · branch used (21 chars) · files 3 files used (64 chars) · repo_doc specs/x.md used (2210 chars)
openrouter/deepseek/deepseek-v4-flash · 3120→240 tok · $0.000512 · 790ms     ← computed
cached (generated 2026-12-10T09:12:00.000Z)                                   ← or cache hit
stated · high
```

On failure the last lines are replaced by
`intent unavailable — <reason>; continuing without it` (info, not error).

**pino** (`req.log` on the routes, the run logger in pre-work), one line per
compute or cache hit:

| Message | Fields |
|---|---|
| `intent computed` | `prId`, `cache` (`miss` \| `forced`), `model`, `provider`, `sources: [{kind, ref, status, chars}]`, `tokensIn`, `tokensOut`, `costUsd`, `durationMs` |
| `intent cache hit` | same fields, `cache: 'hit'`, `durationMs: 0` |
| `intent unavailable` (warn) | `prId`, `cache`, `errorCode`, `durationMs` (compute) or `prId`, `errorCode` (pre-work load) |

PR body, issue and doc text and keys are never logged.

## Local dev: apply the migration

The new `pr_intent` columns come from the generated migration
`server/src/db/migrations/0015_aberrant_silver_centurion.sql`. Migrations are not
applied on API boot. `./scripts/dev.sh` runs `pnpm db:migrate` on every start; if
you start the API by hand, run `cd server && pnpm db:migrate` first, otherwise
`/pulls/:id/intent` fails on the missing columns. Run `pnpm db:seed` to add the
seeded PR #482 intent row to an existing DB (idempotent).
