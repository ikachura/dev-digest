# `@devdigest/reviewer-core` — the review engine

Pure review logic: **diff → prompt → LLM → grounded findings**. No database,
GitHub, or filesystem; the only side effect is an LLM call through an **injected**
`LLMProvider`, which is what makes it mock-testable.

In the starter the **server** (`@devdigest/api`) is its only consumer — for local
reviews in the studio. (The CI runner that runs the same engine in GitHub Actions
is added back in the Export-to-CI milestone, M6.) The server wires it via a tsconfig
path alias (`@devdigest/reviewer-core` → `../reviewer-core/src`) and consumes the
TypeScript **source** directly (tsx in dev, vitest in tests). The package never
emits JS — its `build` is a type-check.

## Pipeline

```mermaid
flowchart LR
  IN["inputs<br/>diff · system prompt · optional slots<br/>(intent · skills · attached docs · specs · repo map …)"] --> PROMPT["assemblePrompt()<br/>prompt.ts"]
  PROMPT --> WRAP["wrapUntrusted() + INJECTION_GUARD<br/>fence untrusted content vs prompt injection"]
  WRAP --> LLM["LLMProvider (injected)<br/>llm/openrouter.ts"]
  LLM --> STRUCT["structured output<br/>llm/structured.ts<br/>Zod → JSON Schema · parse-with-repair"]
  STRUCT --> GROUND["groundFindings()<br/>grounding.ts<br/>mechanical citation gate vs the diff"]
  GROUND --> OUT["Review<br/>verdict · score · grounded findings"]
```

The grounding step is the mandatory gate: a finding that doesn't cite a real line
in the diff is dropped, so the engine can't hallucinate locations. The score is
recomputed deterministically from the **surviving** findings, not trusted from the
model. `review/run.ts` orchestrates the run (single-pass by default).

The engine also accepts optional prompt slots the milestones feed it —
`prDescription`, `intent` (M3), `skills` (M2), `memory` (M7), `attachedDocs`
(project context), `specs`, `callers`, `repoMap` — plus a `reduce()`/map-reduce path and a `toReview()` CI
payload helper used from M6. An empty or missing slot is omitted, so
`assemblePrompt` leaves that section out. The user message order is:

`task → ## PR description → ## PR intent (derived) → ## Skills / rules →
## Relevant memory → ## Repo skeleton → ## Project context → ## Callers of
changed symbols → ## Diff to review`.

`## Project context` holds `attachedDocs` (`{ path, text }`, chosen by the user) before `specs`.
Each attached document is wrapped as `project-doc-N` with a `Document: <path>` line inside, each
spec as `spec-N`. When there is at least one attached document, a fixed trusted explanation comes
first: it tells the model to check the diff against those documents and name the path in a
finding, and that a document never waives a finding. Without `attachedDocs` the section is built
from `specs` alone. `reviewPullRequest` sends the attached documents with every chunk.

`ReviewInput.intent` (M3) is an LLM-derived `Intent` built from author-controlled
PR text, so it is untrusted: `renderIntentBlock` turns it into plain text (intent,
basis · confidence, in/out of scope, risk areas, files the intent does not
explain; empty parts omitted), and it is wrapped with `wrapUntrusted('pr-intent', …)`.
The rendered block is also returned as `assembly.intent` for the run trace. The
server fills `intent` and `specs` (resolved linked docs) from its `intent`
module — see [`../server/src/modules/intent/README.md`](../server/src/modules/intent/README.md).

## Public API

Exported from `src/index.ts`: `assemblePrompt` / `wrapUntrusted` /
`renderIntentBlock` / `outputLanguageRule` (prompt), `groundFindings` /
`groundingSummary` (grounding), `toJsonSchema` / `extractJson` /
`parseWithRepair` (structured output), the `reviewPullRequest` entrypoint
(`ReviewInput`, incl. the optional `intent` and `attachedDocs`) and `reduceReviews`. Contracts (`Review`, `Finding`, `Verdict`, …) come from
`@devdigest/shared`.

## Testing

`npm test` (vitest) — hermetic units with a stubbed `LLMProvider`: prompt
assembly, the grounding gate, `toReview` selection, and a full `run`. No keys,
no network. `npm run typecheck` doubles as the build. See
[`../TESTING.md`](../TESTING.md).
