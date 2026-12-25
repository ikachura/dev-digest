# Plan: PR Brief | Spec: SPEC-03 | Mode: multi-agent (recommended by the planner; accepted under the user's standing wish to take the recommended options, as the main session reports)
File: `specs/SPEC-03-pr-brief.plan.md`

### Summary
A new server module `brief` collects saved facts, builds one message of at most 8,000 tokens, makes at most one model call, checks every file and line in pure functions, and saves the result in the existing `pr_brief` table. No migration. On the client, Overview gets the brief, and Files changed learns to open at a target kept in the page address. What and why: [SPEC-03](./SPEC-03-pr-brief.md).

**Why `multi-agent`:** there are four sizeable units, and two pairs can really run at the same time. The rules on the server do not depend on the jump to a file on the client, and the routes do not depend on the Overview UI once the contract exists. `single-thread` would save the agents' start-up context, but would put about 40 files of two packages into one long main session. The last retro names long main sessions as the most expensive part (`docs/retros/ledger.md`).

### Basis
`specs/SPEC-03-pr-brief.md`, `Status: approved`, no clarification markers.

### Decisions
**The user may notice these**

| ID | Decision | Alternative | Change later | Mark |
|---|---|---|---|---|
| D1 | The reason of a failed generation is shown until the next one or a page reload. It survives switching tabs, and it is not stored on the server. | Keep it in server memory, as Onboarding does | easy | assumption; AC-28 |
| D2 | Generate also waits while the intent is re-read in the background, not only on its first load. After a new commit that read derives a new intent. | Wait only for the first load | very easy | AC-8, from code (`page.tsx:209`) |
| D3 | When the PR files do not fit into the budget, they are cut from the end of this order: core, tests, wiring, docs, boilerplate. A lockfile then never pushes out source files. | GitHub order | very easy | AC-13, from code (`smart-diff/constants.ts:20`) |
| D4 | A reference that fails the check is replaced as a whole: `src/a.ts:999` becomes `[unverified reference]`, not `src/a.ts`. AC-19 is applied literally, so "L2 cache" also loses "L2". | Keep the path, drop the line | easy | AC-19 |
| D5 | In a hunk that only removes lines, each group of removed lines gives one known line. | One line per hunk | easy | Terms |
| D6 | An attached document that is empty is not a "missing" case: it was read, and there is nothing in it. | Name it | very easy | AC-14 |
| D7 | The banner's labels come from `brief.json` too, with the same wording as in Agent runs. `VerdictBanner` gets an optional `namespace`, by default `prReview`, so Agent runs does not change. | Leave these labels in `prReview.json`; that would need a change of AC-31 | easy | AC-4, AC-31 |
| D8 | While the saved brief is loading, the Intent card does not show its own risks. They appear when there is no brief or it could not be loaded, so two lists never flash. | Show them until the brief arrives | very easy | AC-3, AC-5 |
| D9 | The user's own tab switch clears the target from the address. A click on the open tab does nothing. | Keep the target | very easy | AC-26 |

**Technical**

| ID | Decision | Mark |
|---|---|---|
| D10 | `GET` and `POST` answer 200 with `PrBriefState { brief, outdated, failure }`. HTTP errors are only 404, 422, 429, and 500 when the database cannot be read. Failure reasons are our own codes; the provider's text is neither shown nor logged. | AC-28, AC-29, from code (`onboarding/service.ts`) |
| D11 | The contract `PrBrief` is replaced: copies of intent, blast and history are a Non-goal, and nothing uses the old shape. `Risk.kind` becomes `IntentRiskKind`, for which icons and labels exist. | from code (`contracts/brief.ts:149`, `:224`) |
| D12 | The server compares the brief commit with `pull_requests.head_sha`. The client never uses `pr.head_sha` for this: `GET /pulls/:id` returns the live GitHub head, not the stored one. It re-reads the brief when `head_sha` in the PR list changes. | AC-27, from code (`pulls/routes.ts:281`, `:201`) |
| D13 | Client state: the generation runs under a `mutationKey`, read by `useIsMutating` and `useMutationState`, so it survives leaving the Overview tab. The mutation has `gcTime: Infinity`: by default a finished one is forgotten 5 minutes after the tab is left, and the reason of D1 with it. After a finished POST the client shows its answer and then reads the brief once more, because the head may have changed meanwhile. The brief query has one key per PR and `staleTime: 0`; old data stays when a refetch fails. | AC-5, AC-7, from code (`hooks/project-context.ts:154`) |
| D14 | The workspace check runs before `SingleFlight`. The generation itself ends with the whole `PrBriefState`: the new or the kept brief, `outdated` and `failure`. All joined requests return this one value and read nothing afterwards. | AC-7, AC-30, from code (`server/INSIGHTS.md`, 2026-12-25) |
| D15 | PR files are deduplicated by path: two refreshes at once can store a file twice. Files changed shows such a file twice today; only its first card becomes the target. | from code (`blast/repository.ts:36`) |
| D16 | Known lines are read by the lengths in the hunk header. `\ No newline at end of file` is not a line. The client's `parsePatch` counts it today and shifts the numbers after it, so it is fixed. Otherwise a click would land one line off. | AC-17, AC-22, from code (`diff-viewer/helpers.ts:31`) |
| D17 | A caller inside a PR file is given to the model without its line, because that line belongs to the default branch. | Terms, Edge cases |
| D18 | A file named in a `files` or `file` field is compared exactly as the model wrote it, never cleaned, so cleaning cannot turn an invented path into a real one. The texts (summary, titles, explanations, reasons) are cleaned once, before the reference check, and are not cut afterwards: `cleanText` removes NUL and lone surrogates, the brief's own step removes other control and invisible characters. Without this an invisible character could hide a path. | AC-19, AC-27 |
| D19 | An item with a blank title, explanation or reason counts as not named. It does not cause the "could not be confirmed" text. | AC-16, AC-17, AC-20 |
| D20 | `maxRetries: 0`. `maxTokens: 8000` and `temperature: 0.2` are taken from SPEC-02 (same default model). U3.12 notes the real use. | AC-9; numbers: assumption |
| D21 | Error reasons come from `reasonOfError` of the onboarding module. Its return type is narrowed; its behaviour stays. | from code (`onboarding/answer.domain.ts:173`) |
| D22 | Issues are read by a thin exported wrapper around the existing `resolveIssue` and `beforeDeadline`; it only skips `applyBudget`. That step cuts texts at 8,000 characters, so AC-14 could not tell what was cut. Documents get a new method for the same reason: `forReview` applies the 20,000 limit. | from code (`intent/helpers.ts:64`, `project-context/service.ts:246`) |
| D23 | If system text, title and intent leave no room even for the smallest marked form of the first part (D25), no call is made and the result is `internal`. This is not expected: the intent model may write at most 4,000 tokens. | AC-13, from code (`intent/constants.ts:84`) |
| D24 | File links are `Link` with `scroll={false}`: they work with the keyboard and add a history entry. The page keeps `replace` for its tabs. | AC-26, Accessibility |
| D25 | Room for the mark is always kept. A part is taken whole only if everything after it can still be shown: whole, or as the smallest marked form of the next part (its block with `[truncated]`). Otherwise this part is the one that is cut and marked. So a cut part always carries the mark, and "left out" is used only for what comes after it. | AC-13 |
| D26 | Files changed judges the target ("not in the diff", "line not in the diff") and scrolls only after the PR detail and the groups have finished loading or refreshing. A failed refresh counts as finished. | AC-22, AC-24, AC-25, from code (`DiffTab.tsx:96`, `DiffTab/helpers.ts:13`) |

### Design

**Data** — `pr_brief` (`server/src/db/schema/reviews.ts:86`) as it is. `json` holds `PrBrief`. A row that does not parse counts as no brief.

**Contracts** — `contracts/brief.ts`, both copies:
```ts
Risk            = { kind: IntentRiskKind, title, explanation, severity: RiskSeverity, file_refs: string[] }
BriefFocusItem  = { file, line: int > 0, reason, source: 'pr' | 'map' }
BriefPart       = 'files' | 'callers' | 'description' | 'issues' | 'documents'
BriefMissing    = { kind: 'no_intent' } | { kind: 'old_intent' }
                | { kind: 'no_index', reason: BlastIndexReason } | { kind: 'partial_index' }
                | { kind: 'issue', ref, reason: 'not_found' | 'no_token' | 'failed' }
                | { kind: 'document', path, reason: ContextSkipReason }
                | { kind: 'files', stored: int, total: int }
                | { kind: 'cut' | 'left_out', part: BriefPart, refs: string[] }   // refs: issues and documents only
PrBrief         = { commit, indexed_sha: string | null, summary (not empty), risks: Risk[] (max 5, 1–3 files each),
                    review_focus: BriefFocusItem[] (max 5),
                    left_out: { risks: boolean, review_focus: boolean },   // empty because items were dropped
                    missing: BriefMissing[] }
PrBriefFailure  = 'no_files' | 'no_api_key' | 'model_timeout' | 'model_failed' | 'invalid_answer' | 'save_failed' | 'internal'
PrBriefState    = { brief: PrBrief | null, outdated: boolean, failure: PrBriefFailure | null }   // GET: failure is null
```
`contracts/platform.ts`, both copies: the `risk_brief` default becomes `openrouter` / `deepseek/deepseek-v4-flash`. The client has a third copy in `client/src/lib/feature-models.ts`.

**API** (module `brief`, scoped by `getContext`)
| Route | Answer | Errors |
|---|---|---|
| `GET /pulls/:id/brief` | `PrBriefState`; database only | 404, 422 |
| `POST /pulls/:id/brief` (5/min) | waits for the generation, then `PrBriefState` | 404, 422, 429 |

**Core** — `POST`: PR in the workspace, else 404 → `SingleFlight` by PR →
1. Read the PR; its `head_sha` is the brief commit. Read the files. None → `no_files`, no call.
2. Read together: saved intent and issues, blast map, documents.
3. Build the messages. One text per part, in the order of AC-13, each in `<untrusted>` with a constant label. Paths, issue numbers and symbols stand inside the block.
4. One call → check → save → one log record, always in `finally`.
5. Still inside the shared generation: the state for the answer, with `outdated` against the head stored now. Every joined request returns it (D14).

**UI**
- Overview, top to bottom: `BriefCard`; the grid with [`IntentCard` + `BriefRisks`] and `BlastCard`; `ReviewFocus`; description.
- `BriefCard` states: loading → load error with Retry (only without data) → no brief → brief. On top of the last two: running (skeleton or progress note), failure with Retry, waiting for the intent, out of date, "Made without" list.
- Files changed: `?tab=diff&file=<path>&line=<n>`. The target decides which group and card start open, which card is outlined, and what gets scroll and focus.
- Strings: `client/messages/en/brief.json`.

### Work units

```
U1 — Contract, default model, rules of the brief   agent: implementer-backend   wave: 0
depends_on: —
covers: AC-9 (one attempt), AC-10, AC-11, AC-13, AC-14 (cut parts), AC-16, AC-17, AC-18, AC-19, AC-20 (reason); Compatibility
model: opus — the contract other units build on, and the check of untrusted model output
owns (create/modify):
  server/src/vendor/shared/contracts/{brief,platform}.ts, client/src/vendor/shared/contracts/{brief,platform}.ts [edit]
  server/src/modules/brief/{constants.ts,known-lines.domain.ts,references.domain.ts,message.domain.ts,answer.domain.ts} [new]
  server/src/prompts/brief.system.md [new]
  server/src/modules/onboarding/answer.domain.ts [edit: return type of reasonOfError only]
  server/test/brief-rules.test.ts [new]
  server/test/contracts.test.ts [edit], server/test/settings-models.it.test.ts [edit: expects openai / gpt-4.1 today]
reads (do not edit): the spec, server/src/modules/onboarding/{answer.domain,tour.domain,constants}.ts,
  server/src/modules/project-context/{selection.domain,constants}.ts, server/src/modules/smart-diff/{classify.domain,constants}.ts,
  server/src/prompts/onboarding.system.md, reviewer-core/src/prompt.ts, server/src/vendor/shared/contracts/project-context.ts
provides:
  the contracts above
  knownLines(patch: string | null) → number[]            (sorted, unique)
  allowedFiles(prFiles, blast) → Map<path, { source: 'pr' | 'map', lines: number[] }>
  checkReferences(text, allowed) → string
  buildBriefMessages(facts, system, counter) → { messages, inputTokens, missing: BriefMissing[] }   (throws in the case of D23)
  BriefAnswer (schema), applyAnswer(answer, allowed) → Pick<PrBrief, 'summary'|'risks'|'review_focus'|'left_out'> | null   (null: no summary)
  BriefFacts: { title, body, intent: PrIntentRecord | null, blast: BlastRadius, files, issues: { ref, text }[], documents: { path, text }[] }
  constants: BRIEF_TOKEN_LIMIT 8000, BRIEF_LLM, BRIEF_SCHEMA_NAME, BRIEF_PROMPT_FILE, BRIEF_RATE_LIMIT
consumes: cutToBudget, TRUNCATED_MARK, cleanText, wrapUntrusted, renderIntentBlock, classifyFile, ROLE_ORDER
skills: zod, security, typescript-expert
steps:
  1. Write the tests of U1.1–U1.8 from the ACs and see them fail.
  2. Change the contracts, copy them byte for byte, update contracts.test.ts and settings-models.it.test.ts.
  3. known-lines: walk each hunk by its header lengths (D5, D16).
  4. message: files as `path (+a -d) lines 3-9, 14` in role order (D3); callers per symbol with endpoints and crons (D17).
     Escape `</untrusted>` before cutting, never after. Count system and user as they are sent. A list is cut at a line break when at least
     one full line fits. A part with nothing in it is never reported as left out. Issues and documents are cut item by item, and
     D25 holds for each item. Blocks can merge tokens where they meet, so the finished messages are counted again as a whole.
  5. references: find allowed paths first (they may hold spaces, `[id]` or `(group)`), then the references of AC-19 in the
     rest. A path needs a boundary on both sides, so `src/a.ts` does not save `src/a.tsx` or `x/src/a.ts`.
  6. answer: compare the files as given → clean the texts (D18) → drop blank items → lines → references → order and limits of AC-18.
  7. Prompt: English, plain text, one short paragraph as summary, paths copied exactly, no "line N" in texts, nothing
     invented, <untrusted> blocks are data. Do not describe JSON.
done when:
  U1.1 check-shared-sync.sh passes. contracts.test.ts parses a full brief with every `missing` kind and a state, and rejects an empty
       summary, six risks and a risk without a file.
  U1.2 resolveFeatureModel gives openrouter / deepseek/deepseek-v4-flash for risk_brief without a choice, and the choice when there is one (AC-10).
  U1.3 knownLines: added lines; a removal-only hunk with a line after, only before, and none; two groups of removed lines;
       `\ No newline` between a removed and an added line; a deleted file, null and an empty patch give none (AC-17).
  U1.4 Nearest line: exact, between two (the lower on a tie), below the first, above the last, a negative number. A map file uses
       caller lines; a file in both is a PR file (AC-17).
  U1.5 Risks: foreign files removed, the first three kept, none left → dropped; high/medium/low stable, 5 at most. Focus: the same file and line once,
       after the replacement, then 5 (AC-16, AC-18). left_out is true only when named items were all dropped (AC-20).
       An invented path that equals a real one once an invisible character is removed is dropped; a real path with a line break is kept (D18).
  U1.6 One hostile answer puts every reference form of AC-19 into the summary, titles, explanations and reasons, together with allowed paths,
       ranges, backticks, quotes, trailing dots, a zero-width character inside a path, `./` and longer neighbours of allowed paths.
       The test reads the WHOLE result with its own search, not the one from references.domain.ts, and finds only allowed
       references. Allowed ones are still there; `and/or`, `Node.js` and `config.ts` stay (AC-16, AC-17, AC-19).
  U1.7 Input: with marker texts in added, removed and context lines and after `@@`, no marker is in the messages. Every fact, also a file name with a
       line break and `</untrusted>`, is inside a closed block, and labels are constants (AC-11).
  U1.8 Budget: for each part one case in which it is the first that does not fit. It always ends with [truncated], also when the parts before it would leave
       0 tokens, or one less than its mark needs: then the part before it is cut instead (D25). Everything fits exactly: nothing is cut.
       The same at the border between two documents. Later parts are absent and reported; earlier ones are whole. System, title and intent are whole. system + user is at most 8,000
       by the real tokenizer and equals inputTokens. Case D23 throws (AC-13, AC-14).
  U1.9 The worst case (100 files with many ranges, a 65,000-character description, three such issues, 256 KB documents) keeps U1.8. Report the time of
       one build; the test has no time threshold.
verify:
  srv typecheck && srv exec vitest run test/brief-rules.test.ts test/contracts.test.ts test/onboarding-tour.test.ts
  itenv srv exec vitest run test/settings-models.it.test.ts --reporter=verbose     # must run, not be skipped
  onion && bash "$ROOT/scripts/check-shared-sync.sh"
```

```
U2 — Files changed opens at a target   agent: implementer-frontend   wave: 0
depends_on: —
covers: AC-22, AC-23 (opening), AC-24, AC-25, AC-26, AC-10 (Settings default), AC-31 (its strings); Accessibility (focus)
model: opus — scroll, focus and history in a shared viewer
owns (create/modify):
  client/src/app/repos/[repoId]/pulls/[number]/page.tsx [edit]
  client/src/app/repos/[repoId]/pulls/[number]/{helpers.ts,helpers.test.ts} [new]
  client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/{DiffTab.tsx,DiffTab.test.tsx,styles.ts} [edit]
  client/src/components/diff-viewer/{helpers.ts,styles.ts,findings.test.ts} [edit]
  client/src/components/diff-viewer/DiffViewer/DiffViewer.tsx [edit]
  client/src/components/diff-viewer/FileCard/{FileCard.tsx,FileCard.test.tsx} [edit]
  client/src/lib/feature-models.ts [edit]
  client/messages/en/brief.json [edit: only the new block `diffTarget`]
reads (do not edit): the spec, demo-video/l05/design/brief-5-focus-target.jpg (local file), client/src/lib/use-reveal-on-load.ts,
  client/src/components/diff-viewer/{comments.ts,CodeLine/CodeLine.tsx}, client/src/vendor/ui/{kit/Tabs,shell/AppFrame}.tsx,
  DiffTab/_components/SmartDiffGroup/{SmartDiffGroup.tsx,styles.ts}, client/src/components/diff-viewer/FindingComment/FindingComment.test.tsx,
  client/src/test/smoke.test.tsx
provides:
  DiffTarget = { file: string; line: number | null }
  diffTargetHref(prPath: string, file: string, line?: number) → string
  readDiffTarget(params: { get(name: string): string | null }) → DiffTarget | null     (a line that is not a positive integer → null)
  DiffTab props `target: DiffTarget | null` and `filesSettled: boolean`; DiffViewer props `target?: DiffTarget | null` and `targetSettled?: boolean`
consumes: —
skills: security
steps:
  1. Write the tests from the ACs and see them fail. jsdom has no scrollIntoView: define it in the test files that need it.
  2. parsePatch: a line that starts with `\` stays visible but gets no numbers and moves no counter (D16).
  3. page.tsx: read the target from the address and pass it to DiffTab, with `filesSettled` (the PR detail is not being fetched). setTab removes `file` and `line`; a click on the open tab does nothing (D9).
  4. DiffTab: decide only when `filesSettled` is true and the groups are neither loading nor refreshing, or have failed (D26). Until then the list is
     shown without a message or a note. "In the diff" = in the list shown now.
     Not there → the message with the path as plain text at the top of the tab, scrolled into view and focused. There → pass the target down and open its group, also when the file
     joins a group later (a `key` that says whether the group holds the target). DiffViewer gives the target to the first card with this path only.
  5. FileCard with a target: is open whatever its size and outlined; once settled it scrolls one time: to the line (centred), else to its top, below the sticky
     headers (`--pr-header-h`). Then it takes focus without another scroll. A missing line adds a note under the file header.
     The note is a small part of its own: only it needs `brief` messages, so other users of the viewer need none.
  6. Later renders, comments that arrive and polling never scroll again. The user can still close the card.
done when:
  U2.1 A hunk with `\ No newline at end of file` before an added line numbers that line as GitHub does; the existing viewer tests pass (AC-22).
  U2.2 diffTargetHref and readDiffTarget are inverse for paths with spaces, `#`, `&`, `[id]` and Cyrillic; `line=abc`, `0` and `-1` give no line (AC-26).
  U2.3 A target in the collapsed Docs group, and one in a file with more than 200 changed lines, is expanded; scrollIntoView is called on the row
       of that line; only this file is outlined; it has focus (AC-22). With the same file stored twice, grouped and flat, exactly one card
       is outlined, scrolled to and focused.
  U2.4 Without a line the file opens at its top with focus and without a note (AC-23).
  U2.5 A file that is not shown: the tab says "File not in this PR's diff" and the path, no line number anywhere in the message, focus on the message; no file is
       outlined or scrolled to. HTML in the address is shown as text (AC-24).
  U2.6 A line that is not in the patch, also in a file without a patch: open, outlined, at its top, with a note about this line (AC-25).
  U2.7 Cases U2.3 and U2.5 also in the flat fallback, and with groups that load later: nothing is decided or scrolled before they are there.
       Cached groups and an old patch, then a refresh that brings the file or the line: no wrong message in between, one scroll to the right line at the end.
       A refresh that fails: the decision is made with the data there is.
       A re-render with new comments does not scroll again.
  U2.8 The settings list shows openrouter / deepseek/deepseek-v4-flash as the default of Risk Brief (AC-10).
verify:
  cli typecheck && cli exec vitest run DiffTab diff-viewer smoke "[number]/helpers"
  cli test
```

```
U3 — Facts, generation, storage, routes   agent: implementer-backend   wave: 1
depends_on: U1
covers: AC-1 (unreadable row), AC-6, AC-7, AC-9, AC-10, AC-11, AC-12, AC-13, AC-14, AC-15, AC-23 (source, commit), AC-27, AC-28, AC-29, AC-30; Network, Rate
model: opus — joins five modules, concurrency, untrusted input
owns (create/modify):
  server/src/modules/brief/{service.ts,repository.ts,routes.ts} [new]
  server/src/modules/index.ts [edit]
  server/src/modules/intent/{service.ts,source-resolver.ts} [edit: additions only]
  server/src/modules/project-context/service.ts [edit: one new method]
  server/test/brief.it.test.ts [new]
reads (do not edit): the spec, everything U1 owns, server/src/modules/onboarding/{service,repository,routes}.ts, server/test/onboarding.it.test.ts,
  server/src/modules/blast/service.ts, server/src/modules/agents/service.ts, server/src/platform/{single-flight,errors,prompts}.ts, server/src/adapters/mocks.ts
provides:
  the two routes
  IntentService.factsForBrief(workspaceId, prId) → { intent: PrIntentRecord | null, current: boolean,
    issues: { ref, text: string | null, reason: 'not_found' | 'no_token' | 'failed' | null }[] }     (never derives an intent)
  ProjectContextService.forEnabledAgents({ workspaceId, repoId }) → { docs: { path, text }[], unread: { path, reason }[] }
consumes: everything U1 provides, BlastService.get, AgentsService.list, resolveFeatureModel, container.{llm,tokenizer}
skills: zod, security
steps:
  1. Write the tests from the ACs and see them fail. Every app in them gets MockSecretsProvider, MockGitHubClient and MockGitClient.
  2. source-resolver: export a thin wrapper around `resolveIssue` and `beforeDeadline` that reads the linked issues whole, together, without `applyBudget`.
     The behaviour of resolveIntentSources does not change.
  3. project-context: enabled agents in list order, selectPaths of each, each path once, then check whether it can be read. No limit here (D22).
  4. repository.ts: the PR by workspace, its files, read and upsert of `pr_brief`.
  5. service.ts as in Core. The workspace check comes before SingleFlight. A failed save becomes `save_failed` and is not thrown further:
     a database error can quote the brief, and app.ts logs unhandled errors.
  6. routes.ts and one line in modules/index.ts.
  7. Log record: prId, result, modelCalls, provider, model, inputTokens, tokensIn, tokensOut, costUsd, reason, durationMs.
done when:
  U3.1 GET and POST give 404 for an unknown PR and for one of another workspace, also while an allowed generation of it runs (AC-30).
  U3.2 No stored files: no model call, `no_files`, the saved brief unchanged (AC-15).
  U3.3 One completeStructured call with maxRetries 0 and the model of the setting; the checked brief is saved with the commit; GET then returns the same brief
       with 0 model calls and 0 GitHub requests. An unreadable row gives brief null (AC-1, AC-6, AC-9, AC-10, AC-27).
  U3.4 The stored head changes during the generation: the brief keeps the first commit and `outdated` is true; nothing else changes. A changed
       description alone does not mark it (AC-27).
  U3.5 Two parallel POSTs: one model call, equal answers. Also when another generation starts and saves before the first two callers have
       their answers: both still get the result they joined (AC-7).
  U3.6 No key, failed call, timeout, wrong shape, empty summary, failed save: each gives its own reason, with and without a saved brief; a saved one stays as it was (AC-28).
  U3.7 The real OpenRouterProvider against a local http server as baseURL: a wrong and a cut answer cost one request; 503 followed by a good answer
       costs two identical requests and modelCalls stays 1 (AC-9, AC-29).
  U3.8 Each case of AC-14 appears once with its reason; a PR without description, issues and documents has none of them; a map without
       callers and duplicate file rows add no case. No intent: no intent model call either (AC-9, AC-14).
  U3.9 Documents: two enabled agents, one disabled, a usable and an unusable skill, a path in both agents, a missing file, no clone. The order in the message
       and the reasons are right (AC-12, AC-14). Four linked issues: three are read (AC-11).
  U3.10 Real index rows: a map file gives `source: 'map'`, its caller line and the indexed commit; a caller that is a PR file appears without its line (AC-17, AC-23).
        In the real request no patch text appears, and the size by the counter is at most 8,000 and equals inputTokens (AC-11, AC-13).
  U3.11 One log record for a brief, each failure and `no_files`, and one for two joined requests; no marker of a fact, answer, provider error or database
        error is in the log (AC-29). An answer with NUL and half an emoji is saved (AC-27).
  U3.12 One real generation through the running dev stack. Note tokensOut, cost and duration if its log can be read. No threshold, no automatic repeat (D20).
verify:
  srv typecheck && srv exec vitest run test/brief-rules.test.ts intent project-context-routes
  itenv srv exec vitest run test/brief.it.test.ts test/intent.it.test.ts test/project-context.it.test.ts --reporter=verbose   # must run, not be skipped
  onion
```

```
U4 — The brief on Overview   agent: implementer-frontend   wave: 1
depends_on: U1, U2
covers: AC-1 … AC-8, AC-14, AC-15, AC-16, AC-17 (display), AC-20, AC-21, AC-23 (label), AC-27, AC-28, AC-31; Accessibility
model: opus — many states that depend on each other
owns (create/modify):
  client/src/lib/hooks/brief.ts [new], client/src/lib/hooks/{index.ts,intent.ts} [edit]
  client/src/app/repos/[repoId]/pulls/[number]/page.tsx [edit: props of OverviewTab only]
  client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/{OverviewTab.tsx,styles.ts} [edit]
  client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/{constants.ts,OverviewTab.test.tsx} [new]
  OverviewTab/_components/BriefCard/{BriefCard.tsx,index.ts,styles.ts,_components/MissingData/{MissingData.tsx,index.ts}} [new]
  OverviewTab/_components/BriefRisks/{BriefRisks.tsx,index.ts,styles.ts} [new]
  OverviewTab/_components/ReviewFocus/{ReviewFocus.tsx,index.ts,styles.ts} [new]
  OverviewTab/_components/IntentCard/{IntentCard.tsx,constants.ts,helpers.ts,IntentCard.test.tsx} [edit]
  client/src/app/repos/[repoId]/pulls/[number]/_components/VerdictBanner/{VerdictBanner.tsx,VerdictBanner.test.tsx} [edit: optional `namespace`]
  client/messages/en/brief.json [edit]
reads (do not edit): the spec, demo-video/l05/design/brief-{1-overview,3-overview-top,4-risks-and-focus}.jpg (local files), [number]/helpers.ts,
  client/messages/en/prReview.json, _components/ReviewRunAccordion/ReviewRunAccordion.tsx, client/src/lib/hooks/{project-context,onboarding}.ts
provides: useBrief(prId, storedHeadSha), useGenerateBrief(prId) → { generate, isGenerating, failure }
consumes: both routes, PrBriefState (type-only import), diffTargetHref, VerdictBanner
skills: security
steps:
  1. Write OverviewTab.test.tsx from the ACs with a real QueryClient and a mocked fetch, and see it fail.
  2. Hooks as in D12 and D13: a new stored head cancels a running read and reads again. A finished POST cancels reads, writes its answer into the
     cache and then always reads once more; a broken connection re-reads too. The mutation has `gcTime: Infinity`.
     useRegenerateIntent gets a mutationKey, so the brief knows that the intent regenerates.
  3. Move RISK_ICONS, RISK_TONES and the settings links to OverviewTab/constants.ts; IntentCard imports them from there and gets `hideRisks`.
  4. page.tsx passes the newest review (`runs[0]`), `/repos/<id>/pulls/<number>` and `head_sha` of the PR in the list.
  5. Banner: verdict, findings.length, score and agent of that review, exactly as in ReviewRunAccordion, with the brief's summary.
     Labels: `namespace="brief.banner"`; copy the six keys of `prReview.verdict` with their texts to `brief.banner.verdict` (D7).
  6. MissingData groups equal reasons and shows paths and issue numbers. Focus rows of map files carry "default branch" and the first 7 characters of the commit;
     their link has no line. Model texts are plain text.
done when:
  U4.1 No brief: the block with Generate on top; the Intent card shows its risks; no brief sections. Rendering sends no POST (AC-1, AC-3, AC-6).
  U4.2 With a brief: the order of AC-2 in the document, risks in the Intent column, Intent's own risks hidden also with an empty list (AC-2, AC-3).
  U4.3 Banner with a verdict, with dismissed findings counted as in Agent runs; the summary once. No review, or a newest one without a verdict: no banner,
       also when an older one has it. A new or deleted review changes only the banner (AC-4).
  U4.4 Loading: placeholder, no button. Load error: Retry, no Generate. A failed background read keeps the brief (AC-5).
  U4.5 Generating: every Generate button is disabled at once; skeleton without a brief, brief plus note with one. Unmounting and mounting the tab
       keeps this state and then shows the result (AC-7).
  U4.6 While the intent loads, is re-read or regenerates, Generate, Regenerate and Retry are disabled with the text; after a failed intent they are active (AC-8).
  U4.7 Every `missing` kind has its text; `outdated` shows the mark and leaves the content alone; a new `head_sha` in the list re-reads the brief (AC-14, AC-27).
       A POST answer with `outdated: false` that arrives after a read with `outdated: true` ends as out of date.
  U4.8 Every failure code, a 429 and a lost connection show a reason and Retry; a missing key also links to /settings/api-keys;
       `no_files` says that this is the reason; the saved brief stays (AC-15, AC-28).
       The reason is still there after leaving Overview, ten minutes on a fake clock, and coming back; the next generation clears it (D1).
  U4.9 Risks start collapsed, open with the keyboard, show severity and kind as text, and files as links without a line (AC-16, AC-21, AC-23).
       Focus: count of shown items, `file:line`, reason, right links; both empty texts for both sections (AC-17, AC-20, AC-23).
  U4.10 `<img>`, `[a](http://x)` and a URL in model text give no image and no link; the only links made from the brief lead to Files changed or Settings.
  U4.11 No visible string is hard-coded in the new components. With different texts in `brief` and `prReview` the brief, banner included,
       shows only those of `brief`, and VerdictBanner without `namespace` those of `prReview` (AC-31).
verify:
  cli typecheck && cli exec vitest run OverviewTab VerdictBanner ReviewRunAccordion
  cli test
```

```
U5 — Documentation   agent: doc-writer   wave: 2
depends_on: PASS of plan-verifier
covers: — documentation of finished behaviour
model: sonnet — short additions to existing pages
owns (create/modify): README.md, TESTING.md, server/README.md, client/README.md [edit]; server/src/modules/brief/README.md [new]
reads (do not edit): the spec, this plan, the changed code, server/src/modules/blast/README.md
provides / consumes: —
skills: —
steps: M5 row and one bullet in README.md; the routes, one flow diagram and the limits of AC-19 (a bare file name, "L2") in the module README, linked
  from server/README.md; the page's requests and the address target in client/README.md; the new tests in TESTING.md.
done when: U5.1 every route, function and file named exists; U5.2 the known limits are written down.
verify: grep each named path and symbol
```

**Commands used above.** Run them from any folder of the repo; `node_modules` stays as it is.
```bash
ROOT=$(git rev-parse --show-toplevel)
NODE_BIN="$HOME/.nvm/versions/node/v24.22.2/bin"
export PATH="$NODE_BIN:$PATH" pnpm_config_verify_deps_before_run=false
srv()   { (cd "$ROOT/server" && /opt/homebrew/bin/pnpm "$@"); }
cli()   { (cd "$ROOT/client" && /opt/homebrew/bin/pnpm "$@"); }
onion() { (cd "$ROOT" && "$NODE_BIN/node" .agents/skills/onion-architecture/scripts/check-onion.mjs); }
itenv() { ( export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock" TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true; "$@" ); }
```

### Execution order
| Wave | Units in parallel | Why this order |
|---|---|---|
| 0 | U1 `implementer-backend` · U2 `implementer-frontend` | the contract and rules come first; the target in Files changed needs neither |
| 1 | U3 `implementer-backend` · U4 `implementer-frontend` | both build on U1's contract; U4 also needs U2's `diffTargetHref` and takes over `page.tsx` and `brief.json` |
| 2 | U5 `doc-writer` | only after `plan-verifier` says `PASS` |

- Main session after wave 0: `srv typecheck`, `cli typecheck`, `cli test`, sync check. Quick look at `?tab=diff&file=…&line=…` at about 1000 px and wide.
- Main session after wave 1: the same, then a quick look at Overview in each state next to the mockups: about 1000 px and wide, scrolled to the end, `document.documentElement.scrollHeight === innerHeight`.
- **Reviews start after wave 1:** `architecture-reviewer` with `model: opus` (new module, new queries, untrusted text) together with the bug review → fixes → live check → `plan-verifier` → U5.
- Commits: one per wave, plus fixes and docs. Never `server/src/adapters/git/simple-git.ts`. No push.

**Live check procedure**

Use the stack that already runs on :3000/:3001. Do not restart it or start a second one. `tsx watch` and `next dev` pick up code by themselves. A changed prompt file is read again only after the next change of a `.ts` file (`platform/prompts.ts` caches it). First make sure that the stack runs from this checkout; if nothing runs, ask the user.

Data:
- **R** — a PR of the user's imported fork with an index and callers (`GET /pulls/:id/blast`: `totals.callers` above 0)
- **D** — demo PR #482 (no clone, no index)
- **F** — PR #1 of `_local/project-context-fixture` (documents of `Fixture Reviewer` and its skill)

Fixture and demo data are not deleted. Each generation is one cheap paid call; the check makes about six (L1, L3, L4, L7, L8, L10), plus the one of U3.12. L9 makes none.

| # | Steps | Expected | AC |
|---|---|---|---|
| L1 | Open D, look at the network list, press Generate, reload | no POST on opening; the button waits for the intent; skeleton; brief; after the reload the brief at once, without a POST | 1, 2, 3, 6, 7, 8, 27 |
| L2 | Compare the banner on D with the newest run in Agent runs | same verdict, number, score, agent; the text is the brief's summary | 4 |
| L3 | Open F, wait for the intent, press Generate. Then read "Made without" on F and on D (its brief is from L1) | D: no index and the unread issue, if its text links one; F: only documents that could not be read, were cut or left out, each with its path; the state of its index if it is not complete | 12, 14 |
| L4 | Generate on R; compare every risk file and focus line with `pr_files` and `/blast` | only real files and known lines; map items say "default branch" with a commit | 16–19, 23 |
| L5 | On R click a focus item of a PR file, reload, press Back | file and group open, line in view, file outlined, focus on the file; the same after the reload; Back shows Overview | 22, 26 |
| L6 | Click a map item and a risk file; then set `line=999999` and an unknown `file` in the address | message with the path and without a line; file at its top; note about the line | 23, 24, 25 |
| L7 | Start Regenerate on R, switch to Agent runs and back | the old brief with a note, the button disabled, then the new brief | 7 |
| L8 | On D: `update pr_brief set json = jsonb_set(json,'{commit}','"old"') where pr_id = '<D>'`, reload, Regenerate | marked as out of date, content unchanged; the mark goes away | 27 |
| L9 | Only if `GET /settings/secrets-status` shows a provider without a key: choose it for Risk Brief, press Regenerate, restore the choice | reason, Retry, link to the keys, the old brief stays | 10, 28 |
| L10 | Keyboard only on R: Generate, open a risk, follow a file | all of it works; focus lands on the target | 21, 22, Accessibility |
| L11 | If the log of the running stack can be read: the records of L1 and L4 | one record each, `modelCalls: 1`, `inputTokens` ≤ 8,000, no texts | 9, 13, 29 |
| L12 | On D with Overview open: `update pull_requests set head_sha = 'feedc0de0001'` for this PR, wait for the next poll of the list, look at the network list, then set the old value back. (On R the poll stores the real head again before the page sees the change.) | the new head brings one more `GET /pulls/:id`, no POST and no intent request; Generate waits during that read and names the changed files | 8, 32 |

### Test plan
- **Server unit:** `brief-rules.test.ts` [new]; `contracts.test.ts` changed.
- **Server integration:** `brief.it.test.ts` [new]; `settings-models.it.test.ts` changed.
- **Client (RTL):** `OverviewTab.test.tsx` and `[number]/helpers.test.ts` [new]; `DiffTab`, `FileCard`, `findings`, `IntentCard` and `VerdictBanner` tests extended. `DiffTab.test.tsx` must load `brief` messages from now on.
- **e2e:** no new flow. Flow 02 still finds its Intent texts, because the seed has no brief; flow 05 does not use a target. `CI only`; the local check of the same screens is L1 and L5.
- No separate `test-writer` unit: the tests belong to the rules they prove. Test names start with their AC. No test depends on seconds.
- **Final full check:** `srv typecheck`; `itenv srv test`; `onion`; `cli typecheck`; `cli test`; `bash "$ROOT/scripts/check-shared-sync.sh"`; in `mcp/`: `"$NODE_BIN/npm" run typecheck` and `"$NODE_BIN/npm" test`.
- **Invariants:** no change in `reviewer-core/`, `server/src/db/`, `server/src/adapters/` or `server/src/platform/`.

### Cross-model review
Codex CLI 0.180.0, model `gpt-6.3-astra`, read-only and static, 2026-12-25. Verdict: "ready after fixes", 10 findings, 2 blockers. The planner checked each one in the code. No finding needs a spec change, and none is open.

| ID | Severity | Finding | Answer | Reason and evidence | Change in the plan |
|---|---|---|---|---|---|
| X1 | blocker | Joined requests can return different briefs | Accepted | `SingleFlight` shares only the value of the call (`platform/single-flight.ts:16-29`). A read after it can meet the row of a later generation. | D14, Core 5, U3.5 |
| X2 | blocker | A late POST answer hides that the brief is out of date | Accepted | The PR list stores a new head at any time (`pulls/routes.ts:66-74`). The plan also let the POST cancel the very read that would have told so. | D13, U4 step 2, U4.7 |
| X3 | should-fix | A file stored twice gives two targets | Accepted, with a smaller fix | Smart Diff keeps every row (`smart-diff/repository.ts:23-31`, `smart-diff.domain.ts:78-86`) and the viewer draws each (`DiffViewer.tsx:39-41`). Equal paths have one role, so they are always in one list. The first card gets the target; the list itself does not change. | D15, U2 step 4, U2.3 |
| X4 | should-fix | AC-31 is weakened for the banner | Accepted | The component reads its labels from `prReview` (`VerdictBanner.tsx:27`). AC-31 says every label, so the plan changes, not the reading. | D7, U4 files, step 5, U4.11 |
| X5 | should-fix | The first part that does not fit could be left out without a mark | Accepted | AC-13 asks for the mark without an exception. `cutToBudget` needs room for it (`selection.domain.ts:69-77`), so the room is kept in advance. | D25, D23, U1 step 4, U1.8 |
| X6 | should-fix | Cleaning a path field can turn an invented path into a real one | Accepted | AC-16 and AC-17 speak of the exact file. `cleanText` removes only NUL and lone surrogates (`tour.domain.ts:216-218`), so the rest is the brief's own step. | D18, U1 step 6, U1.5 |
| X7 | should-fix | Old cached groups or patches decide the jump too early | Accepted | Cached groups are shown during a refresh (`DiffTab.tsx:103`), and a file without its detail gets a null patch (`DiffTab/helpers.ts:13`). | D26, U2 steps 3-5, U2.7 |
| X8 | should-fix | The failure reason can vanish after a tab switch | Accepted | A finished mutation without observers is removed after 5 minutes (`@tanstack/query-core` 5.101.0, `src/removable.ts:24-30`, `src/mutation.ts:155-163`). `Infinity` sets no timer. | D13, U4 step 2, U4.8 |
| X9 | minor | Reading issues can reuse more | Accepted as a clarification | `resolveIssue` returns the whole text (`source-resolver.ts:101-127`); the cut is in `applyBudget`. The step did not name this. | D22, U3 step 2 |
| X10 | minor | L3 reads a brief that nobody generated | Accepted | The seed has no brief (Non-goal), and no earlier step makes one for F. | L3, number of calls |

### Changes after the approval
| Date | Why | Change |
|---|---|---|
| 2026-12-25 | The bug review of cf069fe: after a push the open page kept the old files, and a new brief carried the new commit. The spec was changed first (AC-8, AC-32). | **U4.12** When `head_sha` of the PR in the list changes, or differs from the head of a loaded detail that is older, the page reads the PR detail again, once per head. That read sends no POST and no intent request (AC-32). **U4.13** While the PR detail is being read, every Generate button is disabled, and the text names what it waits for: the intent, the changed files, or both (AC-8). Owner: U4, files `page.tsx`, `page.test.tsx`, `OverviewTab.tsx`, `OverviewTab.test.tsx`, `BriefCard.tsx`, `brief.json`. `DiffTarget` is exported from the `diff-viewer` folder (architecture review, nit). |

### Coverage
| AC | Units | How it is verified |
|---|---|---|
| AC-1 | U3, U4 | U3.3, U4.1; live check: L1 |
| AC-2 | U4 | U4.2; live check: L1 |
| AC-3 | U4 | U4.1, U4.2; live check: L1 |
| AC-4 | U4 | U4.3; live check: L2 |
| AC-5 | U4 | U4.4 |
| AC-6 | U3, U4 | U3.3, U4.1; live check: L1 |
| AC-7 | U3, U4 | U3.5, U4.5; live check: L1, L7 |
| AC-8 | U4 | U4.6, U4.13; live check: L1 |
| AC-9 | U1, U3 | U3.3, U3.7, U3.8; live check: L11 |
| AC-10 | U1, U2, U3 | U1.2, U2.8, U3.3; live check: L9 |
| AC-11 | U1, U3 | U1.7, U3.9, U3.10 |
| AC-12 | U3 | U3.9; live check: L3 |
| AC-13 | U1, U3 | U1.8, U1.9, U3.10; live check: L11 |
| AC-14 | U1, U3, U4 | U1.8, U3.8, U3.9, U4.7; live check: L3 |
| AC-15 | U3, U4 | U3.2, U4.8 |
| AC-16 | U1, U4 | U1.5, U1.6, U4.9; live check: L4 |
| AC-17 | U1, U3, U4 | U1.3, U1.4, U1.6, U3.10, U4.9; live check: L4 |
| AC-18 | U1 | U1.5; live check: L4 |
| AC-19 | U1 | U1.6; live check: L4 |
| AC-20 | U1, U4 | U1.5, U4.9 |
| AC-21 | U4 | U4.9; live check: L10 |
| AC-22 | U2 | U2.1, U2.3, U2.7; live check: L5 |
| AC-23 | U2, U3, U4 | U2.4, U3.10, U4.9; live check: L4, L6 |
| AC-24 | U2 | U2.5, U2.7; live check: L6 |
| AC-25 | U2 | U2.6; live check: L6 |
| AC-26 | U2 | U2.2; live check: L5 |
| AC-27 | U3, U4 | U3.3, U3.4, U3.11, U4.7; live check: L1, L8 |
| AC-28 | U3, U4 | U3.6, U4.8; live check: L9 |
| AC-29 | U3 | U3.7, U3.11; live check: L11 |
| AC-30 | U3 | U3.1 |
| AC-31 | U2, U4 | U4.11 and a search of the changed components |
| AC-32 | U4 | U4.12; live check: L12 |
| Non-functional | U1–U4 | cost and network: U3.3, U3.9; contract copies: U1.1; keyboard: L10; plain text: U4.10. Rate: 429 cannot appear in vitest (`app.ts:109`), so the route config is checked in review |

### Risks & mitigations
| Risk | Impact | Mitigation |
|---|---|---|
| A cheap model writes paths or lines in its own way | risks and focus items are dropped; the sections look empty | exact paths and line ranges in the input, prompt rules, the honest empty text (AC-20); L4 shows how often it happens |
| The answer is cut at `maxTokens` | a paid call without a brief | lenient limits in the answer schema; U3.7 tests it; U3.12 notes the real use |
| GitHub comments load after the scroll and push the target line | the line leaves the view | the browser's scroll anchoring; L5 waits for the comments and checks again |
| `GET /pulls/:id` deletes and inserts the files without a transaction (`pulls/routes.ts:245`) | a click in that instant says "no changed files" | very short; the next press works. Not changed here |
| OpenRouter may take about 4.5 minutes with its own retries (90 s each) | a lost browser connection | the generation goes on; Retry joins it, and the saved brief appears on the next read |
| Editing server files restarts the API of the other session | a running generation or review stops there | tell the user before wave 0; nothing saved is lost |
| Docker is off, so the integration tests are skipped | false green | `--reporter=verbose` must show them as run |

### Open questions
None blocks the start.
- U3.12 and L4 show whether 8,000 output tokens are enough and how many items the checks drop. If most are dropped, the prompt is tuned in U1's file; the rules of the spec stay.
- D4 shows what the literal text of AC-19 does to words such as "L2 cache". If the user does not want that, the spec changes first.

### Sources read
Everything was opened for this plan; no earlier report was reused.
- **Rules and docs:** root, `server`, `client`, `reviewer-core` and `e2e` `AGENTS.md`; `AGENTS.local.md`; `INSIGHTS.md` of server and client; `TESTING.md`; `specs/README.md`; SPEC-03; the SPEC-02 plan; the SPEC-01 plan (parts); `docs/retros/ledger.md`; both implementer agents; the skills `run-plan`, `cross-model-review`, `onion-architecture` (with its script) and `frontend-architecture`.
- **Task (local files):** `demo-video/l05/hw05-pr-brief.md`, `hw05-decisions.md`, `design/brief-{1,4,5}-*.jpg`.
- **Server:** modules `onboarding`, `intent`, `blast`, `project-context`, `smart-diff` (most files), `pulls/routes.ts`, `settings/feature-models.ts`, `agents/service.ts`, `modules/index.ts`; parts of `agents/repository.ts`, `repo-intel/service.ts`, `reviews`; `app.ts`; `platform/{container,errors,single-flight,resilience,prompts}.ts`; `adapters/{mocks,tokenizer,llm/openai,llm/anthropic,git/diff-parser}`, part of `github/octokit.ts`; `db/schema/reviews.ts`; `prompts/onboarding.system.md`; contracts `brief`, `platform`, parts of `project-context` and `review-api`; tests `onboarding.it`, `settings-models.it`, `contracts`, parts of `intent.it`, `project-context.it`, `onboarding-tour`.
- **reviewer-core:** `prompt.ts`, `llm/openrouter.ts`, part of `llm/structured.ts`.
- **Client:** the PR page; `OverviewTab`, `IntentCard` with tests, `BlastCard`, `DiffTab` with tests, `SmartDiffGroup`, `VerdictBanner`, `FindingsTab`, `ReviewRunAccordion`, `PrDetailHeader`; `components/diff-viewer/*`; hooks `intent`, `onboarding`, `smart-diff`, `blast`, `core`, `reviews`, part of `project-context`; `api.ts`, `providers.tsx`, `feature-models.ts`, `use-reveal-on-load.ts`; `AppFrame`, `Button`, `SectionLabel`; `brief.json`; `smoke.test.tsx`.
- **By search only:** `e2e/specs/05-pr-diff.flow.json`, package READMEs, `seed.ts`, `seed-demo-pr.ts`, installed versions of Next.js (15.5.19) and TanStack Query (5.101.0).
- **Not opened:** `design/brief-2-*.jpg` and `brief-3-*.jpg`.
- **For the cross-model review:** the Codex report; `VerdictBanner` uses and the `verdict` block of `prReview.json`; `removable.ts` and part of `mutation.ts` of the installed `@tanstack/query-core`. The other evidence was read for the plan before.
