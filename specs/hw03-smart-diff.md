# HW03 — Smart Diff

Status: implemented (branch `hw03`; user follow-ups 2026-12-11 recorded in D11b and the follow-up notes). The `planner` agent wrote this plan from the coordinator's research brief. Implementer, test-writer, doc-writer and main agents carry it out in waves.

**Command prefixes used below (AGENTS.local.md):** never run `pnpm install` / `npm install` / `npm ci`. Node is called by absolute path: `$HOME/.nvm/versions/node/v24.22.2/bin/node`. pnpm is `/opt/homebrew/bin/pnpm`, with the nvm node first on PATH and `pnpm_config_verify_deps_before_run=false`.

### Summary
The **Files changed** tab gets a **Smart order** view (the default). It groups the PR's files by role in a fixed order: core → tests → wiring → docs → boilerplate. Each group header shows the role label, the role subtitle, `● N` and the file count. Review findings appear right in the diff. A finding comment sits under its `RIGHT:start_line` line, with a coloured severity bar on the line and a `blocker` / `warning` / `suggestion` label on the right. Findings whose line is not in the patch go into a block at the end of the file card. File cards with findings get a dot.

A new server module `smart-diff` holds a pure path classifier (patterns and `ROLE_ORDER` in one `constants.ts`, reusable in L08) and `GET /pulls/:id/smart-diff`. The route reads `pr_files` plus the latest review per agent; it makes no LLM call. The client takes groups and `finding_lines` from the new `useSmartDiff`, and finding records from `usePrReviews`, filtered with the same latest-review rule (`prFindings`). Run, accept, dismiss and delete invalidate the new query, so the view updates live.

The seed changes so that the demo PR #482 has 9 files with real patches, covering all five roles, and 4 findings. The seed also refreshes a database that was seeded before this change.

### Goal & scope
**Goal:** a reviewer reads the files that matter first and sees the agents' findings on the exact diff lines. This works before any review has run, and nothing calls a model when the tab is viewed.

**In**
- Contract: `SmartDiffRole` gets 5 values, in both `vendor/shared` copies (byte-identical).
- `server/src/modules/smart-diff/`:
  - `constants.ts` (`ROLE_ORDER`, `ROLE_RULES`);
  - `classify.domain.ts` (`classifyFile`);
  - `smart-diff.domain.ts` (`latestReviewIds`, `buildSmartDiff`);
  - repository, service, routes, README;
  - one import + one entry in `modules/index.ts`.
- `GET /pulls/:id/smart-diff`: workspace-scoped, the output is checked with `SmartDiff.parse`, `split_suggestion` is a stub.
- Client diff viewer:
  - `FindingComment` (collapsible) and `UnanchoredFindings` blocks;
  - severity bar and right-hand label on the line;
  - finding dot on the file header;
  - `FileCard` gets a `defaultOpen` prop.
- Files changed tab:
  - Smart order / Original order toggle;
  - group sections with sticky headers;
  - docs and boilerplate start collapsed;
  - separate Show/Hide toggles for GitHub comments and for findings, both visible by default (D11b; originally one shared toggle, D11);
  - "review not run yet" hint;
  - every label comes from `prReview.json → smartDiff`, including today's hardcoded DiffTab strings.
- Hook `useSmartDiff` + `smartDiffKeys`. The query is invalidated in `page.tsx` `onRunDone`, `useFindingAction`, `useDeleteRun` and `useDeleteReview`.
- Seed: the demo PR #482 gets 9 files with patches and 4 findings, applied idempotently to an existing DB too.
- Tests:
  - server: classifier table test (written first), domain test, route test, integration test (IT);
  - client: helpers and RTL tests;
  - e2e flows 04 and 05 updated.
- Docs in the last wave.

**Out**
- A real `split_suggestion` (always `{too_big:false, total_lines, proposed_splits:[]}`), `pseudocode_summary`, any LLM call.
- Refactoring the inline latest-review query in `server/src/modules/pulls/routes.ts:125-166` (that file is on the onion known-debt list). Follow-up.
- Persisting the order choice (URL/localStorage). (Collapsible group headers were originally Out; they were added during implementation — see the D13 revision.)
- Changes to `FindingCard` (app-level) or to `simple-git.ts`, `INJECTION_GUARD`, Host check or loopback binding.
- DB schema or migrations: none needed.

### Decisions & assumptions
- **D1** *from coordinator; code `server/src/vendor/shared/contracts/brief.ts:142`:* only `SmartDiffRole` changes, to `z.enum(['core','tests','wiring','docs','boilerplate'])`, listed in display order. `SmartDiffFile` / `SmartDiffGroup` / `SmartDiff` stay as they are. No finding records go into `SmartDiff`. `SmartDiffResponse = SmartDiff` (`review-api.ts:100-102`) stays. Both copies are changed in one unit.
- **D2** *from coordinator; code `client/src/components/findings/summary.ts:47`:* the client joins two sources:
  - group structure and `finding_lines` come from `useSmartDiff(prId)`;
  - finding records come from `usePrReviews(prId)`, passed through the existing `prFindings(reviews)` (latest review per agent, dismissed excluded), then limited to paths present in `pr.files`.
  - The file dot and the group `● N` use the smart-diff `finding_lines`. While the smart diff is not loaded, or failed (Original order fallback), dots come from the client-filtered findings.
- **D3** *code `server/src/modules/pulls/routes.ts:125-145`; `server/INSIGHTS.md:15`:* the server copy of the latest-review rule is a new pure `latestReviewIds(reviews)` in `smart-diff/smart-diff.domain.ts`. The rule: only `kind='review'`; the key is `agentId ?? 'review:' + id`; newest `createdAt` wins, ties go to the larger `id`. The function sorts its input itself, so it does not trust the order it receives. A JSDoc points to `pulls/routes.ts` and `client/src/components/findings/summary.ts` (keep all three in sync). `pulls/routes.ts` is not refactored (Out).
- **D4** *decision:* dismissed findings are left out of `finding_lines`, dots and `● N`, and get no comment card. A Dismiss therefore removes the comment after the refetch, the same as on the PR list. Accepted findings stay: their card is muted with the existing `prReview.finding.accepted` tag, and they still count.
- **D5** *decision:* the server leaves out empty groups. `groups` holds only non-empty groups, in `ROLE_ORDER`, and the UI renders groups in the order it receives them.
- **D6** *from code `server/src/modules/pulls/routes.ts:284`:* inside a group, files keep the order `pr_files` returns them in. That is the same unordered select the PR detail fallback uses, and in practice GitHub order. `buildSmartDiff` keeps its input order (stable). Original order = `pr.files` order, as a flat list, exactly as today.
- **D7** *decision (pinned in the U1 table test):* glob semantics are written by hand, with no new dependency:
  - A path is normalised first: `\` → `/`, a leading `./` or `/` is removed.
  - A pattern without `/` is matched against the **basename**, so it matches at any depth: `*.lock`, `index.ts`, `.env*`, `README*`.
  - A pattern with `/` is matched against the whole path, anchored at the repo root.
  - `**/` = zero or more leading directories; a trailing `/**` = everything below; `*` = any run of characters except `/`; everything else is literal. Matching is case-sensitive.
  - `dist/` and `build/` match at **any depth** (`**/dist/**`, `**/build/**`), so `client/dist/app.js` is boilerplate. The accepted side effect: `src/build/x.ts` is boilerplate too (pinned, Risk R3).
  - `e2e/**`, `.github/**`, `.claude/**` and `docs/**` are anchored at the repo root.
- **D8** *from coordinator:* classification precedence and display order are two separate constants in `smart-diff/constants.ts`:
  - `ROLE_RULES` is the precedence list: boilerplate → tests → wiring → docs, first match wins, no match → core;
  - `ROLE_ORDER` is the display order: core, tests, wiring, docs, boilerplate.
  - `classifyFile(path): SmartDiffRole` is pure and has no HTTP or DB imports, so L08 can reuse it as a prompt filter.
- **D9** *from coordinator:* `split_suggestion = {too_big:false, total_lines: Σ(additions+deletions over pr_files), proposed_splits:[]}`.
- **D10** *code `server/src/modules/intent/routes.ts:14-35`:* the route is `GET /pulls/:id/smart-diff`:
  - params `IdParams`; `getContext` gives the workspace;
  - the handler is `return SmartDiff.parse(await service.get(workspaceId, req.params.id))`. No route in the codebase uses `schema.response`, so the parse is explicit.
  - Unknown PR or another workspace → 404 (`NotFoundError`); bad uuid → 422.
  - Only the global rate limit applies (`server/AGENTS.md:35`). No GitHub, LLM or git calls.
- **D11** *decision; code `DiffTab.tsx:21-22,48-57`:* one `showComments` state controls three things: GitHub comment threads, finding comments and the not-in-patch block.
  - The severity bar, the right-hand line label and the file dots stay visible when it is off, so the reader still sees where findings are.
  - **Default changes from `false` to `true`**, so findings are visible on open (GitHub threads are now visible by default too).
  - The button shows when `commentCount + findingCount > 0`, and its label count is that sum.
- **D11b** *follow-up (user, 2026-12-11), supersedes D11 and the label-by-content variant:* two separate toggles in the tab header — "Show/Hide comments (N)" for GitHub comment threads (shown only when the PR has GitHub comments) and "Show/Hide findings (N)" for finding comments + the not-in-patch block (shown only when there are findings). Both default to visible; the severity bar, line label and file dots always stay. **Deliberate deviation from assignment P2** ("finding comments hide with the same toggle as GitHub comments"): the single combined toggle read "Hide comments & findings (89)" on real PRs, was long and unclear; the user chose separate toggles.
- **D12** *decision:* Smart order is the default. The choice is local `useState` in `DiffTab` and resets when the tab remounts.
- **D13** *decision; code `client/src/components/diff-viewer/constants.ts:4`, `FileCard.tsx:35-37`:*
  - `FileCard` gets `defaultOpen?: boolean`, read only on mount. When it is undefined, today's `additions+deletions <= AUTO_EXPAND_MAX_LINES` rule applies.
  - In the docs and boilerplate groups, `DiffViewer collapsed` passes `defaultOpen={false}`.
  - **Follow-up (user request, 2026-12-11):** each group header has a ⇕ "Expand / Collapse all files" button (`OpenAllSignal {open, rev}` → `DiffViewer openAll` → `FileCard`, a new rev re-applies it; manual toggles still work). The flat Original order list gets the same button in the tab header (shared `DiffTab/_components/AllFilesToggle`). The file header shows a finding summary — dot in the top severity's colour + that severity's icon + finding count — instead of the bare dot next to the path (D-dot visibility still driven by `filesWithFindings`).
  - **Revised during implementation (coordinator, to match the reference screenshots):** group headers are collapsible accordion buttons (chevron, `aria-expanded`). The docs and boilerplate **groups** start collapsed (their files are not rendered); inside an open group every card follows `AUTO_EXPAND_MAX_LINES`. `DiffViewer collapsed` stays as an unused optional prop.
  - `DiffViewer` keys cards by `f.path` instead of the index.
- **D14** *frontend-architecture §7:* `components/**` must not import `app/**`, so `FindingCard` cannot be reused. A compact `FindingComment` is built in `components/diff-viewer/` from `@devdigest/ui` primitives (`SeverityBadge`, `CategoryTag`, `ConfidenceNum`, `Markdown`, `Button`, `Icon`). Data hooks stay in `DiffTab`, and the diff viewer gets plain data and callbacks (`DiffFindingApi`).
- **D15** *code `client/src/test/smoke.test.tsx:36-44`:* the smoke test renders `DiffViewer` with only the `shell` messages. Every piece that calls `useTranslations("prReview")` (finding dot, line severity label, `FindingComment`, `UnanchoredFindings`) is its own small component and mounts only when findings exist. All new `DiffViewer` / `FileCard` / `CodeLine` props are optional.
- **D16** *code `client/src/vendor/ui/primitives/tokens.ts:10-13`; `client/INSIGHTS.md:25`:* severity colours are `var(--crit)` / `var(--warn)` / `var(--sugg)`. The line bar is `boxShadow: "inset 3px 0 0 <colour>"`. The comment rail uses `borderLeftWidth/Style/Color` longhands only, never mixed with the `borderColor` shorthand. Right-hand label: CRITICAL → `blocker`, WARNING → `warning`, SUGGESTION → `suggestion` (from strings). When several findings sit on one line, the highest severity wins.
- **D17** *from coordinator; code `page.tsx:160-169`, `reviews.ts:69-74,94-98,170-174`:* `smartDiffKeys.detail(prId)` is invalidated in `page.tsx` `onRunDone`, `useFindingAction` (when `prId` is given), `useDeleteRun` and `useDeleteReview`. `["reviews", prId]` is already invalidated in all of them.
- **D18** *from coordinator; `server/INSIGHTS.md:23`:* the seed demo data moves to a new pure data file, `server/src/db/seed-demo-pr.ts`, which imports nothing (no reviewer-core).
  - **Files:** `pr_files` of PR #482 are rewritten outside `if (!pr)` only when the stored `(path, patch)` set differs from `SEED_PR_FILES`. The PR row's `additions` / `deletions` / `filesCount` are set to Σ over the seed files.
  - **Findings:** the 4 demo findings are added to the seed review (`model='seed'`, `kind='review'`, `agentId IS NULL`) when that review has no finding with the same title. A missing seed review (deleted by the user) is not recreated.
  - **Fake key:** the patch line for the secret is `stripeSecretKey: 'sk_live_DEMO_ONLY_not_a_real_key',`. The underscores break the real Stripe key pattern, so secret scanners do not flag `seed-demo-pr.ts`.
- **D19** *code `AGENTS.local.md` (`dev.sh --no-seed`):* the dev stack only shows the new demo after `pnpm db:seed` runs on the dev DB. That writes to the dev DB, so it **needs the user's OK** (Q1). The hermetic e2e DB is seeded fresh by `scripts/e2e.sh`.
- **D20** *code `e2e/specs/04-pr-findings.flow.json:13`:* the seed now has 4 findings, so flow 04's `"2 findings"` becomes `"4 findings"`. Flow 05 gets Smart Diff assertions (U8).
- **D21** *decision:* the hardcoded strings move to `prReview.json → smartDiff`: DiffTab's `"Files changed · {n} files"` (`DiffTab.tsx:60`), `"Show/Hide comments (N)"` (`:55`) and the toast fallback `"Couldn't post the comment to GitHub."` (`:37`). The diff viewer's existing `shell.diffViewer.*` keys stay.
- **D22** *assumption:* `prReview.smartDiff.filesCount` is not used anywhere yet (grep over `client/src`: no `smartDiff` matches), so its value becomes ICU plural. The other existing `smartDiff` keys stay.

### Design

**Contracts** (both copies, byte-identical; `contracts/brief.ts`)
```ts
export const SmartDiffRole = z.enum(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
```
Nothing else changes. `server/test/contracts.test.ts:110-121` gets one more assertion: `SmartDiffRole.options` equals the 5 values in that order, and a `tests` group parses.

**Classifier** (`server/src/modules/smart-diff/constants.ts` + `classify.domain.ts`)
```ts
export const ROLE_ORDER = ['core','tests','wiring','docs','boilerplate'] as const satisfies readonly SmartDiffRole[];
export const DEFAULT_ROLE: SmartDiffRole = 'core';
export const ROLE_RULES: ReadonlyArray<{ role: Exclude<SmartDiffRole,'core'>; patterns: readonly string[] }> = [
  { role: 'boilerplate', patterns: ['*.lock','pnpm-lock.yaml','package-lock.json','yarn.lock','**/dist/**','**/build/**','**/__snapshots__/**','*.snap','*.generated.*','*.min.js'] },
  { role: 'tests',       patterns: ['*.test.ts','*.test.tsx','*.it.test.ts','*.spec.ts','*.spec.tsx','**/test/**','**/tests/**','**/__tests__/**','e2e/**'] },
  { role: 'wiring',      patterns: ['index.ts','index.js','*.config.*','tsconfig*.json','.eslintrc*','.env*','docker-compose*.yml','docker-compose*.yaml','.github/**','.claude/**'] },
  { role: 'docs',        patterns: ['*.md','docs/**','README*','CHANGELOG*','LICENSE*'] },
];
// classify.domain.ts
export function normalizePath(path: string): string;
export function globToRegExp(glob: string): RegExp;      // D7 semantics
export function matchesGlob(path: string, glob: string): boolean; // basename rule when glob has no '/'
export function classifyFile(path: string): SmartDiffRole;        // first ROLE_RULES match, else 'core'
```

**Domain builder** (`smart-diff.domain.ts`)
```ts
export interface ReviewRef { id: string; agentId: string | null; createdAt: Date }
export interface FindingRef { file: string; startLine: number; dismissedAt: Date | null }
export interface FileStat { path: string; additions: number; deletions: number }
export function latestReviewIds(reviews: ReviewRef[]): string[];                    // D3
export function findingLinesByFile(findings: FindingRef[]): Map<string, number[]>;  // dismissed out, sorted unique
export function buildSmartDiff(files: FileStat[], findings: FindingRef[]): SmartDiff; // D5, D6, D9
```

**API** (`server/src/modules/smart-diff/routes.ts`)

| Method / route | Response | Errors |
|---|---|---|
| `GET /pulls/:id/smart-diff` | 200 `SmartDiff` (`SmartDiffResponse`): non-empty groups in `ROLE_ORDER`; each file `{path, additions, deletions, finding_lines}` (`pseudocode_summary` left out); `split_suggestion` stub | 404 PR not in workspace; 422 bad uuid |

Data flow:
1. Route: `getContext`, then `SmartDiffService.get(ws, prId)`.
2. Service, in order:
   - `repo.pullInWorkspace(ws, prId)`; missing → `NotFoundError('Pull request not found')`;
   - `repo.listFiles(prId)`;
   - `repo.listReviewRefs(ws, prId)`;
   - `latestReviewIds(...)`;
   - `repo.listFindings(ids)` (returns `[]` without a query when `ids` is empty);
   - `buildSmartDiff(files, findings)`.
3. Route: `SmartDiff.parse(result)`.

Repository (`SmartDiffRepository(db)`):
- `pullInWorkspace(workspaceId, prId): Promise<{ id: string } | undefined>` — `pull_requests` where `workspace_id` and `id` match.
- `listFiles(prId): Promise<FileStat[]>` — no `orderBy` (D6).
- `listReviewRefs(workspaceId, prId): Promise<ReviewRef[]>` — `reviews` where workspace, PR and `kind='review'` match, `orderBy(desc(createdAt), desc(id))`.
- `listFindings(reviewIds: string[]): Promise<FindingRef[]>` — `findings` where `review_id IN (...)`.

**UI** (route `/repos/:repoId/pulls/:number?tab=diff`)

`DiffTab` (`app/repos/[repoId]/pulls/[number]/_components/DiffTab/`):
- **Header:** `SectionLabel icon="Code"` with the title `t("smartDiff.sectionTitle", {count: filesCount})`. Its `right` slot holds two things:
  - `<DiffOrderToggle value onChange/>`: `role="group"`, `aria-label` `order.label`, two `Button size="sm" kind="tertiary"` (implemented as tertiary: the ghost kind ignores `active`) with `active` / `aria-pressed`, labelled `order.smart` and `order.original`;
  - the comments toggle (D11).
- **"Review not run yet" hint:** a muted line `t("smartDiff.reviewNotRun")`, shown when reviews have loaded and `latestReviewPerAgent(reviews).length === 0`.
- **Smart order:**
  - loading → 3 `Skeleton` rows plus visually-hidden `t("smartDiff.loading")`;
  - error → an inline note `t("smartDiff.loadError")` with a `Retry` button (`refetch`), then the Original list as fallback;
  - ready → one `<SmartDiffGroup role files findingFileCount>` per group, each wrapping `<DiffViewer files={joined} commenting findings filesWithFindings collapsed={COLLAPSED_ROLES.has(role)}/>`.
- **Original order:** `<DiffViewer files={files} commenting findings filesWithFindings/>`, a flat list as today.
- **`SmartDiffGroup` header** (sticky: `position: sticky; top: 0; zIndex: 2`, opaque background):
  - label `t(ROLE_META[role].label)` and muted subtitle `t(ROLE_META[role].subtitle)`;
  - when `findingFileCount > 0`, `t("smartDiff.filesWithFindings", {count})` with `aria-label` `filesWithFindingsAria`;
  - `t("smartDiff.filesCount", {count: files.length})`.

Diff viewer (`client/src/components/diff-viewer/`):
- `findings.ts` (new):
  ```ts
  export interface DiffFindingApi {
    findings: FindingRecord[];            // active findings of the PR (viewer filters by path)
    show: boolean;                        // D11 — hides comments + not-in-patch block
    pendingId: string | null;             // finding whose action is in flight
    onAction: (findingId: string, action: "accept" | "dismiss") => void;
  }
  export function findingAnchorKey(f: Pick<FindingRecord, "start_line">): string; // `RIGHT:${start_line}`
  export function partitionFindings(findings: FindingRecord[], renderedKeys: Set<string>): { matched: Map<string, FindingRecord[]>; unanchored: FindingRecord[] };
  export function topSeverity(findings: FindingRecord[]): Severity | null;         // CRITICAL > WARNING > SUGGESTION
  export function findingLineRange(f: FindingRecord): { start: number; end: number | null }; // end null when single line
  ```
- `DiffViewer` props: `{ files: PrFile[]; commenting?: DiffCommentApi; findings?: DiffFindingApi; filesWithFindings?: ReadonlySet<string>; collapsed?: boolean }`.
- `FileCard` props: `{ file; commenting?; findings?: DiffFindingApi; hasFindings?: boolean; defaultOpen?: boolean }`.
  - Header: a finding dot (`FindingDot`, 7px circle in `var(--accent)`, `role="img"`, `aria-label` `t("smartDiff.fileHasFindings")`, no number) right after the path. It is separate from the existing `MessageSquare` counter.
  - Body: matched findings are passed per line to `CodeLine`. `<UnanchoredFindings>` goes at the end of the body (after `noDiffText` when the patch is null) when `findings.show && unanchored.length > 0`.
- `CodeLine` props: `{ ...existing; lineFindings?: FindingRecord[]; findingApi?: DiffFindingApi }`.
  - When `lineFindings` is non-empty, the row gets the inset severity bar and a right-aligned `LineSeverityMark` (`t("smartDiff.severity.<SEV>")`).
  - When `findingApi.show`, a `<FindingComment>` per finding renders under the row, before the GitHub threads.
- `FindingComment` props: `{ finding: FindingRecord; pending?: boolean; onAction?: (a: "accept" | "dismiss") => void }`.
  - Rail margin as `cs.thread`, severity left border (longhands).
  - Header button (`aria-expanded`, `aria-label` `collapseFinding` / `expandFinding`): `SeverityBadge compact`, title, `CategoryTag`, accepted tag. Clicking it collapses the comment to this one line; expanded is the default.
  - Expanded body: meta row with `t("smartDiff.line" | "smartDiff.lineRange")` and `ConfidenceNum`; rationale `Markdown`; "Suggested fix" (`prReview.finding.suggestedFix`) with suggestion `Markdown`; `Button`s Accept / Dismiss (`prReview.finding.accept/dismiss`, `active` when accepted/dismissed, `disabled={pending}`).
- `UnanchoredFindings` props: `{ findings: FindingRecord[]; findingApi: DiffFindingApi }`. Title `notInPatchTitle`, hint `notInPatchHint`, then a list of `FindingComment`. Layout like `cs.outdatedWrap` / `cs.outdatedTitle`.

**Strings** (`client/messages/en/prReview.json` → `smartDiff`; keys not mentioned keep their values):
```json
"smartDiff": {
  "coreLabel": "Core",
  "testsLabel": "Tests",
  "wiringLabel": "Wiring",
  "docsLabel": "Docs",
  "boilerplateLabel": "Boilerplate",
  "coreSubtitle": "Business logic — review these first",
  "testsSubtitle": "Tests and e2e flows that prove the change",
  "wiringSubtitle": "Barrels, config, env, CI and agent setup",
  "docsSubtitle": "Markdown, READMEs and other docs",
  "boilerplateSubtitle": "Lockfiles, build output, snapshots and generated code",
  "largeTitle": "This PR is large ({lines} changed lines)",
  "largeBody": "Consider splitting it into smaller, focused PRs for easier review:",
  "filesCount": "{count, plural, one {# file} other {# files}}",
  "findingLines": "{count} finding-lines",
  "groupedByRole": "Smart Diff · grouped by role",
  "sectionTitle": "Files changed · {count, plural, one {# file} other {# files}}",
  "filesWithFindings": "● {count}",
  "filesWithFindingsAria": "{count, plural, one {# file with findings} other {# files with findings}}",
  "fileHasFindings": "This file has review findings",
  "order": { "label": "File order", "smart": "Smart order", "original": "Original order" },
  "comments": { "show": "Show comments ({count})", "hide": "Hide comments ({count})" },
  "findings": { "show": "Show findings ({count})", "hide": "Hide findings ({count})" },
  "commentPostFailed": "Couldn't post the comment to GitHub.",
  "severity": { "CRITICAL": "blocker", "WARNING": "warning", "SUGGESTION": "suggestion" },
  "line": "L{line}",
  "lineRange": "L{start}–{end}",
  "collapseFinding": "Collapse finding",
  "expandFinding": "Expand finding",
  "notInPatchTitle": "Findings outside the visible diff",
  "notInPatchHint": "These lines are not part of this file's patch.",
  "reviewNotRun": "Review not run yet — findings will appear on the diff lines after you run a review.",
  "loading": "Grouping files by role…",
  "loadError": "Couldn't group the files — showing the original order.",
  "retry": "Retry"
}
```

**Seed demo PR #482** (`server/src/db/seed-demo-pr.ts`, GitHub alphabetical order)

| # | path | role | +/− | hunk header(s) | notes |
|---|---|---|---|---|---|
| 1 | `.env.example` | wiring | +2 −0 | `@@ -3,3 +3,5 @@` | `RATE_LIMIT_PER_MIN`, `REDIS_URL` |
| 2 | `docs/rate-limiting.md` | docs | +22 −0 | `@@ -0,0 +1,22 @@` | new doc |
| 3 | `package-lock.json` | boilerplate | +24 −0 | `@@ -1180,6 +1180,30 @@` | `ioredis` entries |
| 4 | `src/api/public/index.ts` | wiring | +3 −1 | `@@ -1,4 +1,6 @@` | barrel, exports limited router |
| 5 | `src/api/public/webhooks.ts` | core | +12 −4 | `@@ -20,10 +20,18 @@` | finding at L88 is **outside** the hunk |
| 6 | `src/api/users.ts` | core | +9 −3 | `@@ -40,12 +40,18 @@` | new lines 40–57; L45 is an add line |
| 7 | `src/config.ts` | core | +6 −0 | `@@ -8,6 +8,12 @@` | new L12 = add line with the fake key (D18) |
| 8 | `src/middleware/ratelimit.test.ts` | tests | +40 −0 | `@@ -0,0 +1,40 @@` | |
| 9 | `src/middleware/ratelimit.ts` | core | +48 −0 | `@@ -0,0 +1,48 @@` | L18 = refill constant |

Totals: +166 −8, 9 files. They are computed from the data, not written as literals.

Findings (`SEED_FINDINGS`):
1. `src/config.ts` L12, CRITICAL, existing text.
2. `src/api/users.ts` L45–52, WARNING, existing text.
3. **new** `src/middleware/ratelimit.ts` L18, SUGGESTION, category `maintainability` (or an existing category value from the findings contract), "Magic number for bucket refill rate". Rationale: the refill interval is hardcoded. Suggestion: read it from config.
4. **new** `src/api/public/webhooks.ts` L88–91, WARNING, category `security`, "Webhook signature check ignores timestamp tolerance". Rationale: replayed webhooks pass verification. Suggestion: reject events older than 5 minutes. Not in the patch, so it demonstrates the not-in-patch block.

### Work units

```
U1 — Contract (5 roles) + smart-diff domain: classifier, constants, latest-review rule, builder   agent: implementer-backend   wave: 0
depends_on: —
model: opus — contract other units build on + pinned glob semantics + the latest-review rule
owns (create/modify):
  server/src/vendor/shared/contracts/brief.ts [edit]
  client/src/vendor/shared/contracts/brief.ts [edit]   (cp from server, byte-identical)
  server/src/modules/smart-diff/constants.ts [new]
  server/src/modules/smart-diff/classify.domain.ts [new]
  server/src/modules/smart-diff/smart-diff.domain.ts [new]
  server/test/smart-diff-classify.test.ts [new]
  server/test/smart-diff-domain.test.ts [new]
  server/test/contracts.test.ts [edit]
reads (do not edit): server/src/modules/pulls/routes.ts:115-167, client/src/components/findings/summary.ts, server/src/modules/intent/input-hash.domain.ts (pure-domain style), server/test/pulls-status.test.ts (pure test template), scripts/check-shared-sync.sh
provides / consumes: provides SmartDiffRole (5 values); ROLE_ORDER, DEFAULT_ROLE, ROLE_RULES; normalizePath, globToRegExp, matchesGlob, classifyFile(path): SmartDiffRole; ReviewRef, FindingRef, FileStat, latestReviewIds, findingLinesByFile, buildSmartDiff (signatures in Design).
skills: zod, typescript-expert
steps:
  1. Write server/test/smart-diff-classify.test.ts FIRST as an it.each table and run it so it fails (module missing). Required rows:
     `__tests__/__snapshots__/x.snap`→boilerplate, `.claude/skills/security/SKILL.md`→wiring, `e2e/README.md`→tests, `pnpm-lock.yaml`/`package-lock.json`/`yarn.lock`/`Cargo.lock`→boilerplate, `dist/index.js`→boilerplate (beats index.js), `client/dist/app.js`→boilerplate, `src/build/x.ts`→boilerplate (D7 pinned), `src/__snapshots__/a.test.ts.snap`→boilerplate, `src/api.generated.ts`→boilerplate, `public/vendor.min.js`→boilerplate,
     `src/a.test.ts`, `src/a.test.tsx`, `src/a.it.test.ts`, `src/a.spec.ts`, `server/test/helpers/pg.ts`, `tests/x.ts`, `src/__tests__/util.ts`, `e2e/specs/05.flow.json`→tests,
     `server/src/modules/index.ts`, `src/index.js`, `client/next.config.mjs`, `server/drizzle.config.ts`, `tsconfig.json`, `server/tsconfig.build.json`, `.eslintrc.cjs`, `.env.example`, `docker-compose.yml`, `.github/workflows/ci.yml`→wiring,
     `README.md`, `docs/agent-prompts/README.md`, `docs/diagram.png`, `CHANGELOG.md`, `LICENSE`, `specs/hw03-smart-diff.md`→docs,
     `src/config.ts`, `src/api/users.ts`, `src/indexer.ts`, `src/index.tsx`, `test.ts`, `src/test-utils.ts`, `package.json`, `client/e2e/x.ts` (root-anchored e2e)→core,
     normalisation: `./src/a.test.ts`→tests, `src\\win\\a.test.ts`→tests.
     Also: ROLE_ORDER equals ['core','tests','wiring','docs','boilerplate'].
  2. constants.ts per Design (header comment documents the D7 semantics and says "L08 reuses ROLE_RULES as a prompt filter").
  3. classify.domain.ts: hand-written globToRegExp (escape regex specials; `**/`→`(?:.*/)?`; trailing `/**`→`/.*`; `*`→`[^/]*`; anchored ^…$), basename rule, classifyFile; precompile regexes once at module load. No imports except `import type { SmartDiffRole }`.
  4. smart-diff.domain.ts: latestReviewIds (sort a copy by createdAt desc, id desc; key agentId ?? `review:${id}`; JSDoc cross-refs to pulls/routes.ts:125-145 and client summary.ts), findingLinesByFile (skip dismissedAt != null; sorted unique), buildSmartDiff (classify each file, bucket in ROLE_ORDER, skip empty groups, keep input order, finding_lines from the map or [], total_lines Σ(additions+deletions), too_big false, proposed_splits []).
  5. smart-diff-domain.test.ts: latest per agent (older review of the same agent dropped; equal createdAt → larger id wins; null agent → each review kept; input order ignored); dismissed excluded; duplicate start lines deduped and sorted; findings for paths not in files ignored; group order + empty groups omitted; within-group input order kept; total_lines; result passes SmartDiff.parse.
  6. Contract: change SmartDiffRole in the server brief.ts; `cp -R server/src/vendor/shared/. client/src/vendor/shared/`; contracts.test.ts: assert SmartDiffRole.options and that a `tests` group parses.
done when:
  U1.1 the classifier table test was failing before classify.domain.ts existed (reported) and passes now, with every required row in step 1.
  U1.2 smart-diff-domain.test.ts and contracts.test.ts pass.
  U1.3 scripts/check-shared-sync.sh prints in sync; server + client typecheck pass.
  U1.4 check-onion exits 0; the three smart-diff files import neither fastify, drizzle, db, adapters nor platform.
verify:
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false /opt/homebrew/bin/pnpm exec vitest run test/smart-diff-classify.test.ts test/smart-diff-domain.test.ts test/contracts.test.ts
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false /opt/homebrew/bin/pnpm typecheck
  cd /Users/ihorka/Projects/_test-apps/dev-digest/client && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false /opt/homebrew/bin/pnpm typecheck
  cd /Users/ihorka/Projects/_test-apps/dev-digest && bash scripts/check-shared-sync.sh && $HOME/.nvm/versions/node/v24.22.2/bin/node .agents/skills/onion-architecture/scripts/check-onion.mjs
```

```
U2 — Seed: demo PR #482 with 9 patched files + 4 findings, idempotent refresh   agent: implementer-backend   wave: 0
depends_on: —
model: sonnet — seed data following the existing seed pattern; careful but mechanical
owns (create/modify):
  server/src/db/seed-demo-pr.ts [new]
  server/src/db/seed.ts [edit]
  server/test/seed-demo-pr.test.ts [new]
reads (do not edit): server/src/db/schema/pulls.ts:36-45, server/src/db/schema/reviews.ts, server/src/vendor/shared/contracts/findings.ts (Severity/Category values), client/src/components/diff-viewer/helpers.ts (parsePatch behaviour), e2e/specs/04-pr-findings.flow.json, e2e/specs/05-pr-diff.flow.json, server/INSIGHTS.md:23
provides / consumes: provides `SEED_PR_FILES: ReadonlyArray<{path:string; additions:number; deletions:number; patch:string}>` and `SEED_FINDINGS: ReadonlyArray<{file; startLine; endLine; severity; category; title; rationale; suggestion; confidence}>` (Design → Seed table). Seeded DB state: PR #482 has 9 pr_files with patches, additions 166, deletions 8, filesCount 9; the seed review has 4 findings.
skills: —
steps:
  1. seed-demo-pr.ts: pure data, no imports (not even drizzle). The 9 files in the table's order, with realistic TypeScript/JSON/Markdown patches whose hunk header counts and +/- line counts match additions/deletions exactly. The anchors: config.ts new L12 is the add line `  stripeSecretKey: 'sk_live_DEMO_ONLY_not_a_real_key',`; users.ts new L45–52 are add lines (the per-user query loop); ratelimit.ts L18 is the refill constant; webhooks.ts L88 is outside the hunk. SEED_FINDINGS: the 2 existing findings with the same text, plus the 2 new ones from Design.
  2. seed.ts: inside `if (!pr)` insert the PR with additions/deletions/filesCount = Σ SEED_PR_FILES (no literals), and insert only the seed review (no files, no findings there).
  3. seed.ts, outside `if (!pr)` (after the PR is resolved, before the intent block): compare the stored `(path, patch)` rows of PR #482 with SEED_PR_FILES; when they differ, delete the PR's pr_files and insert SEED_PR_FILES; then update the PR's additions/deletions/filesCount when they differ.
  4. seed.ts, outside `if (!pr)`: find the seed review (prId, kind 'review', model 'seed', agentId IS NULL); when found, insert every SEED_FINDINGS entry whose title is not already on that review. Do not recreate a deleted seed review. Keep the existing pr_intent block unchanged (its hash inputs don't change).
  5. seed-demo-pr.test.ts (pure; imports only seed-demo-pr.ts): for each file, the hunk header counts match the body lines; the count of `+`/`-` lines equals additions/deletions; 9 unique paths. Line anchors (new-side numbering computed in the test): config.ts 12 and users.ts 45..52 are add or ctx lines, ratelimit.ts 18 is present, webhooks.ts 88 is NOT on the new side. No patch matches /sk_live_[0-9a-zA-Z]{24,}/.
done when:
  U2.1 seed-demo-pr.test.ts passes; server typecheck passes; check-onion exits 0.
  U2.2 seed.ts and seed-demo-pr.ts import nothing that reaches @devdigest/reviewer-core (grep the import graph: seed.ts imports only client, schema, seed-prompts, seed-demo-pr, intent/input-hash.domain).
  U2.3 integration.it.test.ts (seed twice) passes when Docker is available. U6 adds the refresh-from-old-state assertions.
verify:
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false /opt/homebrew/bin/pnpm exec vitest run test/seed-demo-pr.test.ts
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false /opt/homebrew/bin/pnpm typecheck
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false /opt/homebrew/bin/pnpm exec vitest run test/integration.it.test.ts --reporter=verbose
  cd /Users/ihorka/Projects/_test-apps/dev-digest && $HOME/.nvm/versions/node/v24.22.2/bin/node .agents/skills/onion-architecture/scripts/check-onion.mjs
```

```
U3 — smart-diff module: repository, service, GET /pulls/:id/smart-diff, registration, README, route test   agent: implementer-backend   wave: 1
depends_on: U1
model: sonnet — route/service/repository mirroring modules/intent; the logic lives in U1's domain
owns (create/modify):
  server/src/modules/smart-diff/repository.ts [new]
  server/src/modules/smart-diff/service.ts [new]
  server/src/modules/smart-diff/routes.ts [new]
  server/src/modules/smart-diff/README.md [new]
  server/src/modules/index.ts [edit]
  server/test/smart-diff-routes.test.ts [new]
reads (do not edit): server/src/modules/intent/{routes,service,repository}.ts (pattern), server/src/modules/_shared/{context,schemas}.ts, server/src/platform/errors.ts, server/src/db/schema/{pulls,reviews}.ts, server/src/modules/smart-diff/{constants,classify.domain,smart-diff.domain}.ts, server/test/intent-routes.test.ts (template), server/src/modules/pulls/routes.ts:223-231 (workspace scoping)
provides / consumes: consumes buildSmartDiff, latestReviewIds, ReviewRef/FindingRef/FileStat (U1). Provides SmartDiffRepository(db) {pullInWorkspace, listFiles, listReviewRefs, listFindings} (Design → API); SmartDiffService(container).get(workspaceId, prId): Promise<SmartDiff>; route GET /pulls/:id/smart-diff → SmartDiffResponse; modules registry entry `smartDiff`.
skills: zod
steps:
  1. repository.ts (Drizzle; `import * as t from '../../db/schema.js'`, `Db` from '../../db/client.js'): the four methods per Design; listFindings([]) returns [] without querying.
  2. service.ts: `constructor(container: Container)` (type-only import) builds `new SmartDiffRepository(container.db)`; get() per Design → Data flow; NotFoundError('Pull request not found').
  3. routes.ts: `withTypeProvider<ZodTypeProvider>()`, `app.get('/pulls/:id/smart-diff', { schema: { params: IdParams } }, async (req) => SmartDiff.parse(await service.get(workspaceId, req.params.id)))`, header comment like intent/routes.ts. No business `if`, no queries.
  4. modules/index.ts: `import smartDiff from './smart-diff/routes.js';` + entry `smartDiff,`; adjust the comment on line 24 (smart-diff now exists).
  5. README.md: purpose, role table and precedence, the D7 glob semantics, the latest-review rule + where it is mirrored, "no LLM / no GitHub", L08 reuse note.
  6. smart-diff-routes.test.ts (buildApp + auth/secrets overrides as in intent-routes.test.ts; vi.spyOn(SmartDiffRepository.prototype, …)):
     (a) unknown PR → 404;
     (b) `/pulls/not-a-uuid/smart-diff` → 422;
     (c) happy path: files of all 5 roles in mixed order; reviews = agent A old + agent A new + null-agent review; findings incl. one dismissed and one on the old review → groups in ROLE_ORDER, finding_lines only from the latest reviews, dismissed excluded, sorted unique; listFindings called with exactly the latest ids; total_lines; `SmartDiff.safeParse(res.json()).success`;
     (d) PR with no reviews → 200, all finding_lines [];
     (e) the LLM override (MockLLMProvider) records 0 calls.
done when:
  U3.1 smart-diff-routes.test.ts passes; the full server unit suite passes.
  U3.2 check-onion exits 0: routes import only service/_shared/@devdigest/shared; service imports no db/adapters/fastify.
  U3.3 server typecheck passes.
verify:
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false /opt/homebrew/bin/pnpm exec vitest run --exclude '**/*.it.test.ts'
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false /opt/homebrew/bin/pnpm typecheck
  cd /Users/ihorka/Projects/_test-apps/dev-digest && $HOME/.nvm/versions/node/v24.22.2/bin/node .agents/skills/onion-architecture/scripts/check-onion.mjs
```

```
U4 — Diff viewer: finding comments, severity bar + label, file dot, not-in-patch block, defaultOpen; smartDiff strings   agent: implementer-frontend   wave: 1
depends_on: U1
model: opus — new shared UI contract (DiffFindingApi) and line anchoring that U5 builds on
owns (create/modify):
  client/messages/en/prReview.json [edit]   (the full `smartDiff` block from Design → Strings, incl. U5's keys)
  client/src/components/diff-viewer/findings.ts [new]
  client/src/components/diff-viewer/findings.test.ts [new]
  client/src/components/diff-viewer/FindingComment/{FindingComment.tsx,index.ts,styles.ts,FindingComment.test.tsx} [new]
  client/src/components/diff-viewer/UnanchoredFindings/{UnanchoredFindings.tsx,index.ts} [new]
  client/src/components/diff-viewer/CodeLine/CodeLine.tsx [edit]
  client/src/components/diff-viewer/FileCard/FileCard.tsx [edit]
  client/src/components/diff-viewer/DiffViewer/DiffViewer.tsx [edit]
  client/src/components/diff-viewer/index.ts [edit]
  client/src/components/diff-viewer/styles.ts [edit]
  client/src/components/diff-viewer/constants.ts [edit]
reads (do not edit): client/src/components/diff-viewer/{comments.ts,helpers.ts,OutdatedComments/OutdatedComments.tsx,CommentThreadView/CommentThreadView.tsx}, client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/{FindingCard.tsx,constants.ts,helpers.ts,styles.ts} (look only; do not import), client/src/vendor/ui/primitives/{Badge,ConfidenceNum,tokens}.tsx|ts, client/src/vendor/ui (Markdown, CategoryTag, Button, Icon exports), client/src/vendor/shared/contracts/{review-api,findings}.ts, client/src/test/smoke.test.tsx, client/src/test/setup.ts, client/INSIGHTS.md
provides / consumes: consumes FindingRecord/Severity types (type-only from @devdigest/shared). Provides (exported from components/diff-viewer/index.ts): `DiffViewer` with props {files; commenting?; findings?: DiffFindingApi; filesWithFindings?: ReadonlySet<string>; collapsed?: boolean}; `type DiffFindingApi`; `findingAnchorKey`, `partitionFindings`, `topSeverity` (Design → UI). FileCard {file; commenting?; findings?; hasFindings?; defaultOpen?}; CodeLine {…; lineFindings?; findingApi?}.
skills: typescript-expert
steps:
  1. prReview.json: write the `smartDiff` block exactly as in Design → Strings; keep every other key.
  2. findings.ts (pure, no React) + constants.ts `SEVERITY_COLOR: Record<Severity,string>` (var(--crit|--warn|--sugg)) + `SEVERITY_RANK`; findings.test.ts: anchor key, partition (matched vs unanchored incl. patch-null → all unanchored, a line only on LEFT → unanchored), topSeverity, line range.
  3. FindingComment (Design → UI): collapsible header with aria-expanded (default expanded), body with line/confidence/rationale/suggested fix/Accept/Dismiss; left border via longhands only (D16).
  4. UnanchoredFindings: title + hint + list, cs.outdatedWrap-style layout.
  5. CodeLine: inset severity bar + right-aligned LineSeverityMark (private sub-component calling useTranslations("prReview")) when lineFindings non-empty; FindingComment list when findingApi.show, rendered before GitHub threads.
  6. FileCard: `defaultOpen` (initial state only; fallback = AUTO_EXPAND rule); filter findings by `file.path`; partition with keysForLine-rendered keys; pass lineFindings to CodeLine for add/ctx lines via `lineKey("RIGHT", ln.newNo)`; private FindingDot (mounted only when hasFindings, D15); UnanchoredFindings at the end of the body when findings.show. DiffViewer: new optional props; `hasFindings = filesWithFindings ? filesWithFindings.has(path) : fileFindings.length > 0`; `defaultOpen={collapsed ? false : undefined}`; key by `f.path`.
  7. index.ts: also export `type DiffFindingApi` and the three helpers.
  8. FindingComment.test.tsx (NextIntlClientProvider with prReview messages): renders severity badge, title, rationale, suggested fix, line range + confidence; Accept/Dismiss call onAction("accept"/"dismiss"); pending disables both; the header toggles collapse (aria-expanded flips, rationale hidden).
done when:
  U4.1 client typecheck + full client test suite pass; smoke.test.tsx is unchanged and green.
  U4.2 no hardcoded user-visible strings in the new or changed diff-viewer files (the existing `title="Add a comment on this line"` in CodeLine stays as is; it is out of scope).
  U4.3 no import from app/** in components/diff-viewer/**; no runtime import from the @devdigest/shared barrel.
  U4.4 no style object mixes `borderColor` with `borderLeftColor`.
verify:
  cd /Users/ihorka/Projects/_test-apps/dev-digest/client && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false /opt/homebrew/bin/pnpm typecheck
  cd /Users/ihorka/Projects/_test-apps/dev-digest/client && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false /opt/homebrew/bin/pnpm test
```

```
U5 — Files changed tab: Smart/Original order, role groups, useSmartDiff, live invalidation, comments toggle   agent: implementer-frontend   wave: 2
depends_on: U1, U3, U4
model: opus — cross-source join (smart diff + reviews), state and invalidation across hooks
owns (create/modify):
  client/src/lib/hooks/smart-diff.ts [new]
  client/src/lib/hooks/index.ts [edit]
  client/src/lib/hooks/reviews.ts [edit]
  client/src/app/repos/[repoId]/pulls/[number]/page.tsx [edit]
  client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.tsx [edit]
  client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/{constants.ts,helpers.ts,helpers.test.ts,styles.ts} [new]
  client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/_components/SmartDiffGroup/{SmartDiffGroup.tsx,index.ts,styles.ts} [new]
  client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/_components/DiffOrderToggle/{DiffOrderToggle.tsx,index.ts} [new]
  client/messages/en/prReview.json [edit]   (only if a key is missing from U4's block; never rename U4's keys)
reads (do not edit): client/src/lib/hooks/intent.ts (key-factory pattern), client/src/lib/api.ts, client/src/components/findings/summary.ts, client/src/components/diff-viewer/{index.ts,findings.ts}, client/src/vendor/ui (SectionLabel, Button, Skeleton, Icon), client/src/vendor/shared/contracts/{brief,review-api}.ts, client/src/app/repos/[repoId]/pulls/[number]/_components/PrDetailHeader/* (check for a sticky header → offset of the sticky group header), client/INSIGHTS.md
provides / consumes: consumes GET /pulls/:id/smart-diff → SmartDiffResponse (U3), DiffViewer/DiffFindingApi (U4), prFindings/latestReviewPerAgent (summary.ts), useFindingAction, usePrReviews, usePrComments, useCreatePrComment. Provides `smartDiffKeys = { all: ["smart-diff"] as const, detail: (prId: string) => ["smart-diff", prId] as const }`, `useSmartDiff(prId: string | null)`; DiffTab props unchanged ({prId, filesCount, files, canComment?}).
skills: —
steps:
  1. hooks/smart-diff.ts (type-only import of SmartDiffResponse; api.get(`/pulls/${prId}/smart-diff`); enabled: !!prId); add `export * from "./smart-diff";` to hooks/index.ts.
  2. reviews.ts: import smartDiffKeys from "./smart-diff"; invalidate `smartDiffKeys.detail(prId)` in useDeleteRun, useDeleteReview (when prId) and useFindingAction (when prId). page.tsx onRunDone: add `qc.invalidateQueries({ queryKey: smartDiffKeys.detail(prId) })` next to the intent invalidation.
  3. DiffTab/constants.ts: `ROLE_META: Record<SmartDiffRole, {label: string; subtitle: string}>` holding the smartDiff message keys; `COLLAPSED_ROLES = new Set<SmartDiffRole>(["docs","boilerplate"])`; `type DiffOrder = "smart" | "original"`, `DEFAULT_ORDER: DiffOrder = "smart"`.
     helpers.ts (pure): `joinGroupFiles(group: SmartDiffGroup, files: PrFile[]): PrFile[]` (patch by path; missing → patch null); `findingFileCount(group): number` (files with finding_lines.length > 0); `filesWithFindingsSet(smart: SmartDiff | undefined, findings: FindingRecord[]): Set<string>` (D2 fallback); `prFileFindings(reviews: ReviewRecord[] | undefined, files: PrFile[]): FindingRecord[]` (= prFindings limited to paths in files); `hasReviewRun(reviews): boolean`.
  4. DiffOrderToggle and SmartDiffGroup per Design → UI (sticky header with an opaque background; `top` offset if PrDetailHeader is sticky).
  5. DiffTab: hooks + state (showComments default true — D11; order default smart — D12); build `findingApi: DiffFindingApi` ({findings, show: showComments, pendingId: action.isPending ? action.variables?.findingId ?? null : null, onAction: (id, a) => action.mutate({ findingId: id, action: a, prId })}); header title / toggles / review-not-run hint; Smart loading / error-fallback / ready and Original branches per Design; move the three hardcoded strings to t("smartDiff.*") (D21).
  6. helpers.test.ts: join keeps group order and attaches patches; findingFileCount; filesWithFindingsSet from smart vs fallback; prFileFindings excludes dismissed, older-review and off-PR findings; hasReviewRun.
done when:
  U5.1 client typecheck + full client test suite pass.
  U5.2 no user-visible string literals in DiffTab/** (all via useTranslations("prReview")).
  U5.3 no fetch outside lib/api.ts; no runtime import from the @devdigest/shared barrel; DiffTab/** imports nothing from another route's _components.
  U5.4 manual check on the dev stack (after Q1 seed OK): PR #482 → Files changed shows Core (4 files, ● 4), Tests, Wiring (2), Docs and Boilerplate (collapsed); config.ts L12 shows a blocker comment; webhooks.ts has a not-in-patch block; Dismiss on a finding removes its card and updates the dot / ● N without a reload; Original order shows the 9 files in seed order.
verify:
  cd /Users/ihorka/Projects/_test-apps/dev-digest/client && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false /opt/homebrew/bin/pnpm typecheck
  cd /Users/ihorka/Projects/_test-apps/dev-digest/client && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false /opt/homebrew/bin/pnpm test
```

```
U6 — Smart-diff integration tests (Postgres) incl. seed refresh   agent: test-writer-backend   wave: 2
depends_on: U2, U3
model: sonnet — test-writer default
owns (create/modify):
  server/test/smart-diff.it.test.ts [new]
reads (do not edit): server/test/intent.it.test.ts (hermetic appWith pattern), server/test/helpers/pg.ts, server/src/db/seed.ts, server/src/db/seed-demo-pr.ts, server/src/modules/smart-diff/**, server/INSIGHTS.md:10,25
provides / consumes: consumes GET /pulls/:id/smart-diff, seed(), SEED_PR_FILES, SEED_FINDINGS.
skills: —
steps:
  1. Scaffolding as in intent.it.test.ts: startPg, seed, buildApp with `secrets: new MockSecretsProvider()` and `github: new MockGitHubClient()` overrides (INSIGHTS: no real keys).
  2. Seeded PR #482: GET → 200; group roles exactly ['core','tests','wiring','docs','boilerplate']; core paths = the 4 src files; finding_lines config.ts [12], users.ts [45], ratelimit.ts [18], webhooks.ts [88]; total_lines 174; passes SmartDiff.parse.
  3. Workspace scoping: a PR in another workspace → 404.
  4. Latest-review rule on a real DB: add a newer review for the same agent with a different finding → the older one's lines drop; a dismissed finding drops; a finding on a path not in pr_files is ignored.
  5. Seed refresh: put the PR in the pre-HW03 state (delete its pr_files, insert the old 4 rows with null patch; delete the 2 new findings) → seed() → 9 files with non-null patches, 4 findings, additions 166 / deletions 8 / filesCount 9; seed() again → still 9 files and 4 findings (idempotent).
  6. Prove the new assertions can fail (e.g. temporarily expect 3 groups), then restore.
done when:
  U6.1 smart-diff.it.test.ts passes under Colima (--reporter=verbose shows ✓, not skipped).
  U6.2 any production defect is reported, not fixed.
verify:
  cd /Users/ihorka/Projects/_test-apps/dev-digest/server && DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false /opt/homebrew/bin/pnpm exec vitest run test/smart-diff.it.test.ts test/integration.it.test.ts --reporter=verbose
```

```
U7 — Files changed tab + diff-viewer RTL tests   agent: test-writer-frontend   wave: 3
depends_on: U4, U5
model: sonnet — test-writer default
owns (create/modify):
  client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.test.tsx [new]
  client/src/components/diff-viewer/FileCard/FileCard.test.tsx [new]
  client/src/lib/hooks/finding-action.test.tsx [new — added during implementation: smart-diff invalidation]
  DiffOrderToggle / SmartDiffGroup / UnanchoredFindings colocated *.test.tsx [new — added after architecture-reviewer nit C2]
reads (do not edit): client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/**, client/src/components/diff-viewer/**, client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/IntentCard/IntentCard.test.tsx (hook-mocking pattern), client/src/test/setup.ts, client/messages/en/{prReview,shell}.json
provides / consumes: consumes DiffTab, DiffViewer/FileCard, useSmartDiff/usePrReviews/usePrComments/useFindingAction (mocked with vi.mock).
skills: —
steps:
  1. DiffTab.test.tsx (NextIntlClientProvider with prReview + shell messages; hooks mocked): Smart order renders group headers in order core → tests → wiring → docs → boilerplate with subtitle, `● N` (N = files with findings, not finding count) and "N files"; empty roles hidden; clicking "Original order" renders the flat list in files[] order and no group headers; docs/boilerplate file bodies start collapsed while a small core file is open; a large core file (> AUTO_EXPAND_MAX_LINES) starts collapsed.
  2. DiffTab.test.tsx (updated for D11b): with 0 GitHub comments only the "Hide findings (N)" toggle shows; clicking it hides finding comments and the not-in-patch block but keeps the line severity label and the file dot; "review not run yet" shows with no reviews; Accept/Dismiss call useFindingAction's mutate with {findingId, action, prId}; the smart-diff loading state and the error fallback (Retry + original list).
  3. FileCard.test.tsx: a finding renders under the RIGHT line equal to start_line with the "blocker" label; a finding whose line is not in the patch (and the patch-null case) lands in the end-of-card block; the dot is present without a number and separate from the comment counter; defaultOpen false keeps the body closed.
  4. Prove each new test can fail once (break an expectation), then restore.
done when:
  U7.1 the client suite passes; every coordinator-listed client behaviour has a test (grouping/order toggle, collapse defaults, dot & ● N, comment under line, not-in-patch, Accept/Dismiss callback, toggle hiding).
  U7.2 defects are reported, not fixed.
verify:
  cd /Users/ihorka/Projects/_test-apps/dev-digest/client && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false /opt/homebrew/bin/pnpm test
```

```
U8 — e2e flows: findings count + Smart Diff on PR #482   agent: main   wave: 3
depends_on: U2, U5
model: sonnet — two JSON flow edits
owns (create/modify):
  e2e/specs/04-pr-findings.flow.json [edit]
  e2e/specs/05-pr-diff.flow.json [edit]
reads (do not edit): e2e/AGENTS.md, e2e/README.md, e2e/lib/assert.ts, scripts/e2e.sh
provides / consumes: consumes the seeded demo (U2) and the Smart Diff UI (U5).
skills: —
steps:
  1. Flow 04: `"2 findings"` → `"4 findings"` (label updated).
  2. Flow 05, after the `src/config.ts` wait: wait for text "Smart order", "Core", "Business logic — review these first", "Hardcoded Stripe secret key in commit", "blocker", "Findings outside the visible diff"; then `find role button click --name "Original order"` and wait for "src/config.ts" again. Update the description.
  3. Validate the JSON (`node -e "JSON.parse(require('fs').readFileSync(...))"`); run scripts/e2e.sh as far as this machine allows (agent-browser and e2e/node_modules are missing locally → the flows run in CI).
done when:
  U8.1 both files are valid JSON; locally scripts/e2e.sh reaches "seeded"; CI e2e passes.
verify:
  cd /Users/ihorka/Projects/_test-apps/dev-digest && $HOME/.nvm/versions/node/v24.22.2/bin/node -e "for (const f of ['e2e/specs/04-pr-findings.flow.json','e2e/specs/05-pr-diff.flow.json']) JSON.parse(require('fs').readFileSync(f,'utf8'))"
  mkdir -p /tmp/pnpm-bin && ln -sf /opt/homebrew/bin/pnpm /tmp/pnpm-bin/pnpm && cd /Users/ihorka/Projects/_test-apps/dev-digest && PATH=/tmp/pnpm-bin:$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false ./scripts/e2e.sh
```

```
U9 — Docs: Smart Diff   agent: doc-writer   wave: 4
depends_on: U1–U8 + architecture-reviewer / plan-verifier fixes
model: sonnet — doc-writer default
owns (create/modify):
  server/src/modules/smart-diff/README.md [edit]   (add a Mermaid request-flow diagram; keep U3's content)
  server/README.md [edit]   (API map: GET /pulls/:id/smart-diff)
  client/README.md [edit]   (route map: Files changed → /pulls/:id/smart-diff + /pulls/:id/reviews)
  e2e/README.md [edit]      (flow table rows 04/05)
  TESTING.md [edit]         (new suites: smart-diff-classify/domain/routes, seed-demo-pr, smart-diff.it, DiffTab/FileCard/FindingComment)
  README.md [edit]          (roadmap: M3 Smart Diff done)
reads (do not edit): specs/hw03-smart-diff.md, server/src/modules/smart-diff/**, client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/**, client/src/components/diff-viewer/**
provides / consumes: —
skills: —
steps:
  1. Module README: flow diagram (route → service → repository → domain), role table, glob semantics, the latest-review mirrors.
  2. Update the API and route maps, the e2e table, the TESTING suite map, the roadmap row.
  3. Mention the dev-DB re-seed step (`pnpm db:seed`) for the new demo.
done when:
  U9.1 every path, route and command in the docs exists in the tree; Mermaid renders.
verify:
  cd /Users/ihorka/Projects/_test-apps/dev-digest && git diff --stat -- '*.md'
```

### Waves

| Wave | Units (agent) in parallel | Why this order |
|---|---|---|
| 0 | U1 (implementer-backend, opus), U2 (implementer-backend, sonnet) | U1 changes the contract and adds the domain that every other unit builds on. The seed (U2) has no dependency. Their files do not overlap. |
| 1 | U3 (implementer-backend, sonnet), U4 (implementer-frontend, opus) | U3 needs U1's domain. U4 needs the 5-role type from U1 and owns `prReview.json` with the full `smartDiff` block. |
| 2 | U5 (implementer-frontend, opus), U6 (test-writer-backend, sonnet) | U5 builds on U4's `DiffViewer` props and U3's route. Running it after U4 keeps typecheck green in the shared checkout. U6 tests U2 + U3 against Postgres. |
| 3 | U7 (test-writer-frontend, sonnet), U8 (main) | RTL tests over the finished UI; e2e needs both the seed and the UI. |
| — | architecture-reviewer (diff) + plan-verifier (saved plan) → fix every FAIL | Before docs. |
| 4 | U9 (doc-writer, sonnet) | Docs describe the verified result. |

### Test plan
- **server-unit:**
  - `smart-diff-classify.test.ts` (U1, written first: table with the pinned rows);
  - `smart-diff-domain.test.ts` (U1);
  - `contracts.test.ts` (U1, 5-role assertion);
  - `seed-demo-pr.test.ts` (U2, patch consistency + anchors + no real-key pattern);
  - `smart-diff-routes.test.ts` (U3: 404, 422, happy path with latest/dismissed, no reviews, 0 LLM calls, `SmartDiff.safeParse`).
- **server-integration:** `smart-diff.it.test.ts` (U6: seeded PR groups and `finding_lines`, workspace 404, latest-review on a real DB, seed refresh from the pre-HW03 state, idempotency). `integration.it.test.ts` stays green.
- **client:**
  - `findings.test.ts` and `FindingComment.test.tsx` (U4);
  - `DiffTab/helpers.test.ts` (U5);
  - `DiffTab.test.tsx` and `FileCard.test.tsx` (U7);
  - `smoke.test.tsx` unchanged and green.
- **e2e:** flow 04 (`4 findings`), flow 05 (Smart Diff headers, finding comment, `blocker`, not-in-patch block, Original order) (U8; run in CI).

Final full check:
```
cd /Users/ihorka/Projects/_test-apps/dev-digest/server && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false /opt/homebrew/bin/pnpm typecheck
cd /Users/ihorka/Projects/_test-apps/dev-digest/server && DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false /opt/homebrew/bin/pnpm test
cd /Users/ihorka/Projects/_test-apps/dev-digest/client && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false /opt/homebrew/bin/pnpm typecheck && PATH=$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false /opt/homebrew/bin/pnpm test
cd /Users/ihorka/Projects/_test-apps/dev-digest && $HOME/.nvm/versions/node/v24.22.2/bin/node .agents/skills/onion-architecture/scripts/check-onion.mjs && bash scripts/check-shared-sync.sh
mkdir -p /tmp/pnpm-bin && ln -sf /opt/homebrew/bin/pnpm /tmp/pnpm-bin/pnpm && cd /Users/ihorka/Projects/_test-apps/dev-digest && PATH=/tmp/pnpm-bin:$HOME/.nvm/versions/node/v24.22.2/bin:$PATH pnpm_config_verify_deps_before_run=false ./scripts/e2e.sh
```
(reviewer-core is untouched; its suite does not need to run.)

### Acceptance criteria
Mapping to the assignment's priorities → units:
- [ ] **AC1 (P1)** In Smart order, files are grouped core → tests → wiring → docs → boilerplate, and empty groups are hidden. → U1, U3, U5
- [ ] **AC2 (P1)** `classifyFile(path)` is pure and follows the stated first-match rules. Patterns and `ROLE_ORDER` live in one `smart-diff/constants.ts` with no HTTP or DB imports. The table test was written first and includes `__tests__/__snapshots__/x.snap`→boilerplate, `.claude/skills/security/SKILL.md`→wiring and `e2e/README.md`→tests. → U1
- [ ] **AC3 (P1)** `GET /pulls/:id/smart-diff` is workspace-scoped (404 for a foreign or unknown PR, 422 for a bad uuid). It returns groups in `ROLE_ORDER`, `finding_lines` (sorted unique start lines from the latest review per agent, dismissed excluded) and the `split_suggestion` stub, with no LLM call. → U1, U3, U6
- [ ] **AC4 (P1)** A group header shows the role label, the role subtitle, `● N` (files with findings) and "N files". → U4 (strings), U5
- [ ] **AC5 (P1)** A file card with findings shows a dot next to the path, with no number, separate from the GitHub comment counter. → U4
- [ ] **AC6 (P1)** A finding comment renders under the `RIGHT:${start_line}` line with severity, title, rationale, suggested fix, line + confidence and Accept/Dismiss. The line has a coloured severity bar and a right-hand label `blocker` / `warning` / `suggestion`. → U4, U5
- [ ] **AC7 (P1)** Findings whose line is not in the patch, or whose patch is null, appear in a block at the end of the file card. → U4
- [x] **AC8 (P1, revised by D11b)** "Hide comments (N)" appears only when there are GitHub comments and hides only them; "Hide findings (N)" appears only when there are findings and hides finding comments + the not-in-patch block. Both are visible by default. → U4, U5
- [ ] **AC9 (P1)** A Smart order / Original order segmented toggle; Original is the `files[]` order as a flat list. → U5
- [ ] **AC10 (P1)** The docs and boilerplate groups start collapsed (group-level accordion, see D13 revision); the other groups are open and their cards follow `AUTO_EXPAND_MAX_LINES` per file. → U4, U5
- [ ] **AC11 (P1)** Grouping works before the first review, and viewing makes no LLM call. After Run review, Accept, Dismiss or delete, the tab updates without a reload. → U3, U5
- [ ] **AC12 (P1)** `SmartDiffRole` has 5 values and both shared copies are byte-identical. → U1
- [ ] **AC13 (P1)** On the dev stack (after re-seeding), PR #482 shows 9 files across all 5 roles, with patches and findings on config.ts L12, users.ts L45, ratelimit.ts L18, and webhooks.ts L88 not in the patch. The seed refreshes an already-seeded DB idempotently. → U2, U6
- [ ] **AC14 (P2)** The route checks its output with `SmartDiff.parse`. → U3
- [ ] **AC15 (P2)** The Test plan suites are green; check-onion reports 0 new violations; shared contracts are in sync; e2e 04/05 pass in CI. → U1–U8
- [ ] **AC16 (P3)** Sticky group header. → U5
- [ ] **AC17 (P3)** A finding comment collapses to one line. → U4
- [ ] **AC18 (P3)** Empty state "Review not run yet". → U5
- [ ] **AC19 (P3)** Every label comes from `prReview.json → smartDiff`, including the old hardcoded DiffTab strings. → U4, U5
- [ ] **AC20 (P3)** Docs are updated (module README, server/client READMEs, e2e README, TESTING, roadmap). → U9

### Risks & mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| R1: the dev DB was seeded before this change and the user starts with `--no-seed` | The demo still shows 4 files with no patch; the feature looks broken | The seed refresh runs outside `if (!pr)` (D18); Q1 asks to run `pnpm db:seed`; U5.4 checks manually after that |
| R2: dots / `● N` (smart diff) and cards (reviews) briefly disagree | The dot shows with no card, or the other way round, for about a second after an action | Both queries are invalidated together (D17); both use the same rule (D3, `prFindings`); U6 and U7 test both sides |
| R3: `**/build/**` and `**/dist/**` at any depth | Source under `src/build/` is labelled boilerplate | Pinned in the table test; documented in the README; a one-line change in constants if the user prefers root-only (Q2) |
| R4: new `useTranslations("prReview")` calls inside the diff viewer | The smoke test (shell messages only) logs or fails | D15: those parts mount only when findings exist; the smoke test stays unchanged (U4.1) |
| R5: default `showComments` changes to `true` | GitHub threads now show by default (behaviour change) | A stated decision (D11); one click hides them; Q3 |
| R6: e2e 04 asserted "2 findings" | CI e2e fails after the seed change | U8 updates it to "4 findings" in the same change |
| R7: a secret scanner flags the seed's fake Stripe key | Push blocked | D18 uses a format that breaks the `sk_live_[0-9a-zA-Z]{24,}` pattern; the U2 test asserts it |
| R8: U5 runs before U4 is done (shared checkout) | Typecheck fails on unknown props | U5 is in wave 2 and depends on U4 |
| R9: the seed imports something that reaches reviewer-core | The e2e CI `db:seed` fails (`server/INSIGHTS.md:23`) | `seed-demo-pr.ts` has no imports; U2.2 checks the import graph |
| R10: no stable ORDER BY on `pr_files` | In-group order could differ from GitHub order | Same select as the PR detail fallback (D6); the domain keeps input order; switch to an explicit order if it shows up |
| R11: sticky group header under the sticky PR header | The headers overlap | U5 checks `PrDetailHeader` styles and sets `top`; manual check |

### Open questions
- **Q1 (user):** may an agent run `pnpm db:seed` against the dev DB so PR #482 shows the new demo files and findings? Or will you run it? It writes only to the demo PR's rows, idempotently.
- **Q2 (user):** should `dist/` and `build/` match at any depth (planned; `client/dist/app.js` → boilerplate) or only at the repo root?
- **Q3 (user):** is it OK that GitHub comment threads become visible by default together with findings (one shared toggle, D11)? The alternative, a separate findings toggle, goes against the assignment's "same toggle". **Resolved 2026-12-11: superseded by D11b — the user chose separate toggles.**
- **Q4 (coordinator, follow-up):** refactor `server/src/modules/pulls/routes.ts:125-166` to call `latestReviewIds` (removes one copy of the rule and part of the onion debt)? Not in this plan.

### Sources read
- opened: /Users/ihorka/Projects/_test-apps/dev-digest/specs/m3-intent-layer.md (style reference, lines 1-412, 520-627)
- opened: /Users/ihorka/Projects/_test-apps/dev-digest/server/AGENTS.md, /Users/ihorka/Projects/_test-apps/dev-digest/client/AGENTS.md, /Users/ihorka/Projects/_test-apps/dev-digest/server/INSIGHTS.md, /Users/ihorka/Projects/_test-apps/dev-digest/client/INSIGHTS.md (AGENTS.md / AGENTS.local.md via context)
- opened: /Users/ihorka/Projects/_test-apps/dev-digest/server/src/vendor/shared/contracts/brief.ts:130-179, /Users/ihorka/Projects/_test-apps/dev-digest/server/src/vendor/shared/contracts/review-api.ts:1-40
- opened: /Users/ihorka/Projects/_test-apps/dev-digest/server/src/modules/index.ts, /Users/ihorka/Projects/_test-apps/dev-digest/server/src/modules/intent/routes.ts, /Users/ihorka/Projects/_test-apps/dev-digest/server/src/modules/intent/repository.ts:1-107 (incl. grep), /Users/ihorka/Projects/_test-apps/dev-digest/server/src/modules/pulls/routes.ts:110-179 and 215-314
- opened: /Users/ihorka/Projects/_test-apps/dev-digest/server/src/db/seed.ts:1-259, /Users/ihorka/Projects/_test-apps/dev-digest/server/src/db/schema/pulls.ts:30-54
- opened: /Users/ihorka/Projects/_test-apps/dev-digest/server/test/integration.it.test.ts, /Users/ihorka/Projects/_test-apps/dev-digest/server/test/intent-routes.test.ts:1-60, /Users/ihorka/Projects/_test-apps/dev-digest/server/test/contracts.test.ts:105-134; grep over server/test (seed / 482 / counts / prFiles)
- opened: /Users/ihorka/Projects/_test-apps/dev-digest/client/src/app/repos/[repoId]/pulls/[number]/page.tsx, .../_components/DiffTab/DiffTab.tsx, .../_components/FindingCard/FindingCard.tsx, .../_components/FindingCard/constants.ts
- opened: /Users/ihorka/Projects/_test-apps/dev-digest/client/src/components/diff-viewer/{DiffViewer/DiffViewer.tsx, FileCard/FileCard.tsx, CodeLine/CodeLine.tsx, comments.ts, index.ts, styles.ts, constants.ts}; glob of components/diff-viewer/**
- opened: /Users/ihorka/Projects/_test-apps/dev-digest/client/src/components/findings/summary.ts, /Users/ihorka/Projects/_test-apps/dev-digest/client/src/lib/hooks/{reviews.ts:1-180, intent.ts, index.ts}, /Users/ihorka/Projects/_test-apps/dev-digest/client/messages/en/prReview.json, /Users/ihorka/Projects/_test-apps/dev-digest/client/src/test/smoke.test.tsx
- grep: client/src/vendor/ui (Tabs, Badge/SeverityBadge, Chip, ConfidenceNum, EmptyState, ErrorState, SectionLabel, Skeleton, Toggle); SmartDiff usages repo-wide; `smartDiff` usages in client/src (none); DiffViewer/FindingCard importers; e2e/specs `--text` waits and e2e mentions of 482/config.ts
- glob: server/src/modules/intent/*, README.md, server/README.md, client/README.md, e2e/README.md, TESTING.md, specs/README.md, .agents/skills/pr-self-review/routing.json (existence only)
- reused from coordinator's research brief (not re-opened): FindingCard props/i18n, tokens.ts:10-13, Badge.tsx:52, platform.ts:187 PrFile, findings.ts:11 Severity, reviews/routes.ts:145 + review.repo.ts:58, helpers.ts parsePatch, OutdatedComments, e2e/specs/05-pr-diff.flow.json details, frontend-architecture §7 (preloaded skill)
