# Plan: Multi-Agent Review | Spec: SPEC-08 | Mode: multi-agent
File: specs/SPEC-08-multi-agent-review.plan.md

### Summary
A launch with `agentIds` creates one row in the existing `multi_agent_runs` table and one agent run per agent. The existing executor then runs all agents in parallel through `p-queue`, at most 10 at once. A new read-only server module, `multi-agent`, turns the saved runs and findings into one answer: columns, totals and groups. The client gets one agent choice shared by the PR page and a Configure page, and a results page that reads that answer every 2 seconds while an agent runs. What and why: [SPEC-08](SPEC-08-multi-agent-review.md).

### Basis
`specs/SPEC-08-multi-agent-review.md`, Status: approved, no `[NEEDS CLARIFICATION]`. It can be built as written; no contradiction found.

### Decisions

**Questions answered under delegation.** All are the planner's recommendations, accepted under delegation, not the user's words.

| # | Question | Chosen | Reason |
|---|---|---|---|
| Q1 | The PR page can also delete only the review of a run (`DELETE /reviews/:id`). The run then stays `done` without a result and would be compared as "did not flag" | Treat it like a deleted agent run: its column leaves the page | The UI calls this "Delete review run". Anything else shows a false "did not flag" |
| Q2 | A user cancels while the model is answering. Today the result is saved afterwards and the run turns from `cancelled` to `done` | It stays `cancelled` and the late result is not saved | AC-22. Otherwise the page stops reading on "cancelled" and shows something else after a reload. Cost: a paid answer is dropped |
| Q3 | Which agents count as "no estimate" (AC-7)? | Those without an average time or without an average cost | Either gap makes one of the two totals incomplete |
| Q4 | When does a cancelled agent end, for the total time (AC-31)? And one that is deleted while it runs? | When it is marked cancelled, or deleted | That is when the user sees it end |
| Q5 | How does the menu address "show" the latest run (AC-15)? | It replaces itself with the address of that run or of the Configure page | No second copy of either page; Back works |
| Q6 | A run opened under the address of another repository | "Not found", as in AC-37 | Otherwise the sidebar and the page would name different repositories |
| Q7 | `TESTING.md`, `client/src/lib/hooks/index.ts`, `server/test/contracts.test.ts` and `client/src/components/app-shell/helpers.test.ts` are not in the spec's list of shared files, but B may need them | A does not touch them | The spec calls any other file changed by both an error |

**Technical decisions**
- **D1** *from spec* (AC-8, AC-10) — `agentIds` is a third form of `POST /pulls/:id/review`. The answer has `multi_agent_run_id` only for this form, so the two old answers stay the same.
- **D2** *from code* — A bad UUID gives 422 from the route schema, as for `agentId`. Empty, over 10 different ids, or mixed with `agentId`/`all` gives 400 `invalid_run_request`; an unknown agent gives 404 (`reviews/service.ts:56-67`). Ids are put in lower case before they are compared and counted. All checks run before the first insert.
- **D3** *from code* — The limit uses `p-queue`, already a server dependency (`project-context/document-store.ts:4`).
- **D4** *assumption* — Parent and agent runs are inserted in one transaction, so a failed launch leaves nothing.
- **D5** *from spec* (AC-12, AC-22, AC-31) — An agent run ends exactly once, in one transaction used by completing, cancelling and deleting:
  1. Lock the run row, for completing and cancelling only if it is still `running`. No such row → nothing is written and the caller is told so.
  2. Write the result: for `done` the review, its findings, `last_reviewed_sha` and the status together; for a delete, remove the review and the run.
  3. If the run was `running` and has a parent: lock the parent and set `finished_at` when it is null and no run of it is `running`.

  So `cancelled` and `done` exclude each other, and an ended run never changes. Two agents ending together cannot both miss the end time, and the page never sees "all ended" without it. Deleting an ended run and `reapStaleRunningRuns` never write `finished_at`, so after a restart the total is "—".
- **D6** *from spec* (AC-33) — `loadDiff` also returns the commit, `null` when it used the stored files (`reviews/diff-loader.ts:29`).
- **D7** *Q2, from code* — If saving a result finds the run already ended or deleted, the executor drops the result and goes the way of a cancelled run. Saving the trace has its own error handling: a failure is logged and never changes the status of the run.
- **D8** *from code* — New module `server/src/modules/multi-agent/`. It reads all tables in one read-only `repeatable read` transaction, as `agent-performance/repository.ts:11` does.
- **D9** *from code* — The contracts `MultiAgentRun`, `AgentColumn`, `Conflict` and `ConflictTake` are used nowhere, so they are changed freely. `Conflict` becomes `FindingGroup`, because the list also holds agreements. Unused `provider`, `model` and `verdict` leave `AgentColumn`; `AgentColumnFinding` is replaced by `FindingRecord`, which `FindingCard` and the trace drawer already take.
- **D10** *from spec* (AC-26, AC-29) — A take holds finding ids. Title and "dismissed" come from the columns of the same answer, so they cannot differ between the views and the block.
- **D11** *assumption* — Findings of an agent are ordered by severity, file, line, id. Equal titles for a group are settled the same way.
- **D12** *from code* — `FindingCard` moves to `client/src/components/findings/`, because two routes use it. Its title becomes a real button: today the header is a `div` with `onClick`, so the keyboard cannot open it.
- **D13** *from code* — `MAX_AGENTS = 10` exists once in the server and once in the client. A runtime import of `contracts/platform` would break `next dev`, because that file imports `./knowledge.js` (client/INSIGHTS.md, 2026-12-05).
- **D14** *assumption* — In Tabs, the address holds the agent run id: a deleted agent has no agent id. Which finding is open stays in component state.
- **D15** *assumption* — One index, on `agent_runs.multi_agent_run_id`.
- **D16** *from code* — A finding links to GitHub only when the commit is saved. A link to another commit could point to wrong lines.
- **D17** *from code* — The new hooks are imported from their own file, not through the hooks barrel (Q7).
- **D18** *from spec* (AC-24) — 30% stays in one constant. The similarity check of the main session is information, not a gate. A change of the number goes to `spec-creator`; nobody tunes it in code.

### Design

**Data** — `server/src/db/schema/runs.ts`, one generated migration (0018), no backfill:
- `multi_agent_runs`: `finished_at timestamptz null`, `commit_sha text null`.
- `agent_runs`: `multi_agent_run_id uuid null` → `multi_agent_runs.id`, `on delete set null`, with an index.

**Contracts** — canonical in `server/src/vendor/shared/contracts`, byte-identical copy in `client/`.
```ts
// platform.ts
RunRequest          += agentIds?: uuid[]
// review-api.ts
ReviewRunResponse   += multi_agent_run_id?: string
// observability.ts   (imports FindingRecord from ./review-api.js)
AgentColumn          = { run_id, agent_id|null, agent_name|null, status: 'running'|'done'|'failed'|'cancelled',
                         error|null, score|null, summary|null, duration_ms|null, cost_usd|null, cost_estimated,
                         findings: FindingRecord[] }          // score, summary, findings only for 'done'
FindingGroupTake     = { run_id, severity: Severity|null, finding_ids: string[] }        // null = did not flag
FindingGroup         = { file, start_line, end_line, title, severity, is_conflict, takes: FindingGroupTake[] }
MultiAgentRun        = { id, repo_id, pr_id, pr_number, pr_title, ran_at, columns, groups,
                         total_duration_ms|null, total_cost_usd|null, total_cost_estimated, runs_without_cost,
                         commit_sha|null, pr_changed }        // groups is [] until all agents ended
LatestMultiAgentRun  = { id: string|null }
AgentRunEstimate     = { agent_id, avg_duration_ms|null, avg_cost_usd|null, cost_estimated }
```

**API**

| Route | Answers |
|---|---|
| `POST /pulls/:id/review` `{agentIds}` | 200 with `multi_agent_run_id`; 400, 404, 422 (D2); limit 10 per minute as today |
| `GET /multi-agent-runs/:id` | 200 `MultiAgentRun`; 404 (AC-37) |
| `GET /repos/:id/multi-agent-runs/latest`, `GET /pulls/:id/multi-agent-runs/latest` | 200 `LatestMultiAgentRun`; `id: null` if none |
| `GET /agents/run-estimates` | 200 `AgentRunEstimate[]`; an agent without such runs is absent |

**Core/pipeline** — `reviews/run-executor.ts`: diff and intent once → save the commit → `PQueue({ concurrency: 10 })` over `runOneAgent`. No prompt change, no change in `reviewer-core/`.

**UI**

| Address | Shows |
|---|---|
| `/repos/:repoId/multi-agent` | moves on to the latest run or Configure (Q5) |
| `/repos/:repoId/multi-agent/configure?pr=<id>&agents=<id,id>` | Configure page |
| `/repos/:repoId/multi-agent/:runId?view=tabs&agent=<run id>` | results |

Strings: `prReview.json` (`runReview`, new `configureRun`), `runs.json` (`page`, `column`, `tabs`, `conflicts`). `shell.json` already has the menu label.

### Work units

Paths are relative to the worktree root. All units first run "Shell setup" below, and never the e2e command. `$MAIN` is the main checkout; the caller passes both as absolute paths. No unit edits anything outside the worktree.

```
U1 — Contracts, migration and parallel launch   agent: implementer-backend   wave: 0
depends_on: —
covers: AC-8, AC-9, AC-10, AC-11, AC-12, AC-22 (status), AC-31 (saving), AC-33 (saving); Security (limit), LLM cost, Compatibility
model: opus — contract, schema and concurrency that everything else builds on
owns (create/modify):
  server/src/vendor/shared/contracts/{platform,review-api,observability}.ts [edit]
  client/src/vendor/shared/contracts/{platform,review-api,observability}.ts [edit, byte-identical]
  server/src/db/schema/runs.ts [edit]
  server/src/db/migrations/0018_*.sql, server/src/db/migrations/meta/* [new/edit, only by db:generate]
  server/src/modules/reviews/{routes,service,repository,run-executor,diff-loader,helpers,constants}.ts [edit]
  server/src/modules/reviews/repository/{run,review,pull}.repo.ts [edit]
  server/test/run-executor-parallel.test.ts [new], server/test/multi-agent-launch.it.test.ts [new]
  server/test/{run-executor-context,run-executor-intent,agent-skills}.test.ts [edit: their fake repositories follow the new completeAgentRun; expected texts stay]
  server/test/reviews-helpers.test.ts [edit]
reads (do not edit): the spec, server/INSIGHTS.md, server/src/platform/{sse,run-logger,errors}.ts, server/src/adapters/mocks.ts,
  server/test/{reviews.it.test.ts,phase1-hardening.test.ts}, server/test/helpers/{pg,runs}.ts, mcp/src/api-client.ts
provides:
  all contracts and columns in "Design"
  ReviewRepository.createMultiAgentRun({ workspaceId, prId, agents }) → { id, runIds }; saveReviewedCommit(multiAgentRunId, sha)
  ReviewRepository.completeAgentRun(runId, values, result?: { review, findings, headSha }) → { review, findings } or null when the run was no longer running
  executeRuns(…, logger?, multiAgentRunId?)
  loadDiff(…) → { diff, commit: string | null }
consumes: —
skills: zod, postgresql-table-design, security
steps:
  1. Change the three contract files, copy them. Add the columns, run db:generate (do not migrate any database).
  2. helpers.ts: one pure function checks the request and returns the unique agentIds in lower case. resolveTargets loads each agent in the workspace; all checks before any insert (D2).
     The contract has no min or max for agentIds, so that empty and too many give 400 and not 422.
  3. createMultiAgentRun in one transaction (D4). runBus.begin for every run after it.
  4. completeAgentRun, cancelRunIfRunning and deleteAgentRun share the transaction of D5, always locking in the order run, then parent. Use clock_timestamp(), not now(), which is the start of the transaction.
     The executor no longer calls insertReview, insertFindings and markReviewed by themselves; remove them from the repository class if nothing else uses them. Do not touch reapStaleRunningRuns.
  5. Executor: PQueue with MAX_PARALLEL_AGENTS = 10. Each job catches its own error as the loop body does today, so addAll never rejects early.
  6. Save the commit only with a parent and only when loadDiff gives one. A failed save is logged and never fails the run.
  7. runOneAgent: a null from completeAgentRun for a result → RunCancelledError. saveRunTrace gets its own try/catch, and runBus.complete is called in every case (D7).
done when:
  U1.1 check-shared-sync.sh passes; the migration only adds three nullable columns, one foreign key and one index.
  U1.2 Unit, a model that waits: 3 agents are all in the model call before one answers; with 12 agents never more than 10, and all 12 end; one diff load and one intent call (AC-11).
  U1.3 Unit: one agent fails and one is cancelled, the third is saved as done (AC-12). An agent cancelled during the model call ends as cancelled and saves no review (Q2).
  U1.4 Unit: the commit is saved for a git diff; not when git throws or gives an empty diff; not without a parent (AC-33).
  U1.5 Integration: agentIds with a repeated id gives one parent and unique runs, and its id in the answer; the same for one agent (AC-8). `agentId` and `all: true`
       have no such field, no parent row, and the same keys as before (AC-10).
  U1.6 Integration, exact status and error code: empty, 11 different ids, with agentId, with all (true and false) → 400 invalid_run_request; unknown agent and another workspace's agent → 404 not_found;
       bad UUID → 422 validation_error. The counts of both run tables do not change (AC-9). One id in upper and lower case gives one run; 10 ids plus one of them in the other case pass (AC-8).
  U1.7 Integration: finished_at is null while one run is running and set when the last one ends; two runs ended at the same time still set it (repeat 20 times);
       cancelling the last one sets it; reaping does not (AC-31).
  U1.8 The existing review, executor and agent-skills tests pass with unchanged expected texts.
  U1.9 Unit: the trace cannot be saved after a good result → the run stays done with its numbers, and no second status is written (AC-12, AC-22).
  U1.10 Integration: cancelling and completing one run at the same time, 20 times → either cancelled without a review, or done with its review and findings, never a mix. Completing an ended run changes nothing.
       Deleting the last running run while a sibling is done sets finished_at; deleting an ended run when finished_at is null leaves it null; deleting and completing at the same time leaves no review without its run (AC-31).
  U1.11 Integration with nodeEnv "production" and a silent log: ten launches with an empty agentIds give 400, the eleventh gives 429, and no run is created (Security).
verify:
  srv typecheck; srv exec vitest run run-executor agent-skills reviews-helpers phase1 contracts
  itenv srv exec vitest run test/multi-agent-launch.it.test.ts test/reviews.it.test.ts --reporter=verbose     # must run, not be skipped
  onion; bash "$ROOT/scripts/check-shared-sync.sh"; cli typecheck
  (cd "$ROOT/mcp" && "$NODE_BIN/npm" run typecheck && "$NODE_BIN/npm" test)
```

```
U2 — Module multi-agent: results, groups, estimates   agent: implementer-backend   wave: 1
depends_on: U1
covers: AC-6, AC-15 (API), AC-17 (API), AC-20 (order), AC-22 (data), AC-24, AC-25 (data), AC-26, AC-27, AC-29, AC-31, AC-32, AC-33, AC-37 (API); LLM cost, Security
model: opus — new queries and the comparison rules
owns (create/modify):
  server/src/modules/multi-agent/{routes,service,repository,constants}.ts [new]
  server/src/modules/multi-agent/{grouping.domain,result.domain}.ts [new]
  server/src/modules/index.ts [edit: one import, one entry]
  server/test/multi-agent-domain.test.ts [new], server/test/multi-agent.it.test.ts [new]
reads (do not edit): the spec, everything U1 owns, server/src/modules/agent-performance/{routes,service,repository}.ts, server/src/modules/reviews/helpers.ts,
  server/src/modules/_shared/{context,schemas}.ts, server/src/db/schema/{reviews,pulls,agents}.ts, server/test/{agent-performance.it.test.ts,helpers/pg.ts}
provides:
  the four GET routes of "API"
  groupFindings(columns) → FindingGroup[] and titleWords(title) → Set<string>, titleSimilarity(a, b) → number, exported from grouping.domain.ts
consumes: the contracts and columns of U1; findingRowToDto (reviews/helpers.ts:34)
skills: zod, security
steps:
  1. Write the domain tests from the ACs and see them fail. grouping.domain.ts has only type imports from @devdigest/shared, so the main session can run it alone.
  2. Titles: lower case, split on /[^\p{L}\p{N}]+/u, drop the fixed common words, use a Set. Shared words / words of the shorter title >= 0.3. An empty title is never similar. The constant and the words sit in constants.ts.
  3. Grouping: per file, link pairs with a shared line and (same category or similar titles), then union-find. The dismissed state is not an input. Lines of a group: smallest start to largest end.
  4. result.domain.ts, pure: columns by agent name, then run id, deleted agents last; drop `done` runs without a review (Q1); totals; groups only when no run is running; pr_changed = saved commit and another head_sha.
  5. repository.ts: one snapshot (D8). Every table is limited to the workspace, the review join too. No query inside a loop. Findings only for `done` runs.
  6. Latest: ran_at desc, id desc, and only a parent with at least one column that would be shown (the same rule as step 4). ran_at is the launch; the id only keeps the answer stable for equal times.
  7. Estimates: row_number() over (partition by agent_id order by ran_at desc, id desc), status done, source local, first 5, then avg. avg skips nulls; cost_estimated if any used cost is an estimate.
done when:
  U2.1 Links: another file, no shared line, or another category with other words → no link; touching at one line, same category or 30% → link; just below 30% → none; A–B and B–C → one group;
       two findings of one agent can be linked; upper case, punctuation and common words do not count (AC-24).
  U2.2 Takes: every done agent in column order; highest severity with all its finding ids; null for "did not flag"; failed and cancelled agents absent.
       Conflict: a missing agent or different highest severities; the same severity from all → none (AC-26, Terms).
  U2.3 Order by agents, severity, file, line; the title is the one of the most severe finding (AC-26, AC-27).
  U2.4 Dismissing or accepting changes neither the groups nor a severity (AC-29).
  U2.5 Totals: 0 is a known cost; runs_without_cost counts only ended runs; one estimate marks the sum; no finished_at → null (AC-31, AC-32).
  U2.6 Integration: running, done, failed (with and without an error), cancelled and deleted-agent runs in one answer (AC-20, AC-22). A parent of another workspace, an unknown id and one
       without agent runs → 404. A done run whose review was deleted has no column; if it was the only one → 404, and "latest" gives the older run (AC-15, AC-17, AC-37).
       Of two launches that overlap, the one started later is the latest, also when the other ends after it. With equal ran_at both "latest" routes give the same run on every call.
  U2.7 Integration: pr_changed is false for the same head, true for another one, false without a commit (AC-33).
  U2.8 Integration: 6 done local runs → the first 5 count; ci, failed and other workspaces' runs do not; unknown costs are left out of the average; no run → no entry (AC-6). 0 calls of the mock model and GitHub.
verify:
  srv typecheck; srv exec vitest run test/multi-agent-domain.test.ts
  itenv srv exec vitest run test/multi-agent.it.test.ts --reporter=verbose     # must run, not be skipped
  onion
```

```
U3 — Agent choice, PR page, menu, shared hooks   agent: implementer-frontend   wave: 1
depends_on: U1
covers: AC-1, AC-3 to AC-7 (shared rules), AC-13, AC-14, AC-17, AC-21 (reading), AC-23 (refresh after a decision); Accessibility, Text
model: opus — the choice, launch and polling rules that both new pages rely on
owns (create/modify):
  client/src/lib/hooks/multi-agent.ts [new], client/src/lib/hooks/multi-agent.test.tsx [new]
  client/src/lib/hooks/reviews.ts [edit], client/src/lib/hooks/{finding-action,delete-review}.test.tsx [edit]
  client/src/lib/pulls-order.ts [new], client/src/lib/pulls-order.test.ts [new], client/src/app/repos/[repoId]/pulls/page.tsx [edit: use it]
  client/src/components/agent-picker/** [new, tests included]
  client/src/app/repos/[repoId]/pulls/[number]/_components/RunReviewDropdown/** [edit]
  client/src/app/repos/[repoId]/pulls/[number]/_components/PrDetailHeader/** [edit, test new]
  client/src/app/repos/[repoId]/pulls/[number]/{page.tsx,page.test.tsx} [edit]
  client/src/vendor/ui/{nav.ts,nav.test.tsx} [edit]
  client/messages/en/prReview.json [edit: runReview]
reads (do not edit): the spec, client/INSIGHTS.md, client/src/lib/{api.ts,format.ts,providers.tsx}, client/src/lib/hooks/{core,agents,agent-performance}.ts,
  client/src/vendor/ui/kit/{Dropdown,Checkbox}.tsx, client/src/vendor/ui/primitives/Button.tsx, client/src/components/app-shell/helpers.ts,
  $MAIN/my-learning/hw-07/design/review-1-pr-agent-picker.png
provides:
  lib/hooks/multi-agent.ts: multiAgentKeys, useMultiAgentRun(runId), useLatestMultiAgentRun({ repoId } | { prId }), useRunEstimates()
  components/agent-picker: MAX_AGENTS, useAgentChoice(agents, initialIds?) → { chosen, isChosen, toggle, clear, selectAll },
    useLaunchAgents(repoId) → { launch(prId, agentIds), pending, error }, RunAgentsButton, summarizeEstimates(chosen, estimates) → { durationMs, costUsd, estimated, missing }
  lib/pulls-order.ts: sortPullsByUpdated(pulls, "newest" | "oldest")
consumes: the contracts of U1 (type-only imports); the routes of U1 and U2
skills: —
steps:
  1. Hooks. useMultiAgentRun: refetchInterval 2000 while a column is running, else false; after a 404 no retry and no interval, even if older data says "running". All three hooks: staleTime 0, refetchOnMount "always".
  2. useRunReview sends { agentIds }, skips the global error toast, and invalidates reviews, pr-runs, pr-active-runs and multiAgentKeys. Finding actions, useDeleteRun and useDeleteReview also invalidate multiAgentKeys.
  3. useAgentChoice: null = "not changed yet" → the enabled agents, or initialIds if given. Ids that no longer exist are dropped. The state lives in the caller, so closing the list or a failed launch keeps it.
  4. RunAgentsButton: count, disabled rules of AC-4, limit text. The error of a launch stands next to it with role="alert".
  5. RunReviewDropdown: its own panel (the vendor Dropdown closes on every click). Trigger with aria-expanded, Escape closes and returns the focus, outside click closes. Agents, "disabled" as text, time or "—", Clear, run, "Configure agents…" → /agents,
     merged/closed warning, and a link to /agents when there are none.
  6. PrDetailHeader: remove the three run callbacks (page.tsx too); add a link to the latest multi-agent run when there is one.
  7. nav.ts: "Multi-Agent Review", key multi-agent, icon Users, first in GLOBAL. activeKeyFor already knows it. Test the active key in nav.test.tsx, not in helpers.test.ts (Q7).
done when:
  U3.1 All enabled agents checked, a disabled one listed as text, unchecked and choosable; Clear and Select all (AC-3).
  U3.2 The button shows the number and is disabled for 0, 11, no PR and while sending; 11 shows the limit (AC-4).
  U3.3 summarizeEstimates: largest time, sum of known costs, missing per Q3; no estimates at all → "—" and the button still works (AC-7).
  U3.4 PR page: a launch posts exactly the chosen ids and opens the new run's address; a 500 keeps the panel, the choice and shows the error (AC-13). The merged warning shows and the launch works (AC-5).
  U3.5 The link is there with a latest run and absent without one or after an error (AC-17).
  U3.6 useMultiAgentRun reads every 2 s while running and stops after; a running answer followed by a 404 stops it too; opening again reads again (AC-21, AC-37). Accept and dismiss mark the run's data as old (AC-23).
  U3.7 Menu item in GLOBAL, equal to shell.json, active on the results and Configure addresses (AC-14).
  U3.8 The panel can be opened, used and closed with the keyboard only. No unused run strings remain in prReview.json.
verify:
  cli typecheck; cli exec vitest run multi-agent finding-action delete-review pulls-order agent-picker RunReviewDropdown PrDetailHeader "[number]/page" nav
  cli test
```

```
U4 — Configure page and menu address   agent: implementer-frontend   wave: 2
depends_on: U2, U3
covers: AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-13, AC-15, AC-16 (target), AC-36, AC-38; Accessibility, Text
model: sonnet — composes the finished parts of U3
owns (create/modify):
  client/src/app/repos/[repoId]/multi-agent/page.tsx [new], client/src/app/repos/[repoId]/multi-agent/page.test.tsx [new]
  client/src/app/repos/[repoId]/multi-agent/configure/** [new, tests included]
  client/messages/en/prReview.json [edit: new block configureRun]
reads (do not edit): the spec, everything U3 provides, client/src/lib/{format.ts,repo-context.tsx,hooks/core.ts,hooks/agents.ts}, client/src/vendor/ui/kit/SelectInput.tsx,
  client/src/app/repos/[repoId]/pulls/page.tsx, $MAIN/my-learning/hw-07/design/{review-2-configure-empty,review-3-configure-agents}.png
provides: /repos/:repoId/multi-agent, /repos/:repoId/multi-agent/configure
consumes: useLatestMultiAgentRun, useRunEstimates, components/agent-picker, sortPullsByUpdated, usePulls, useAgents
skills: —
steps:
  1. multi-agent/page.tsx: wait for a fresh answer (not only cached data), then router.replace to the run or to configure. Placeholder while loading, error with Retry.
  2. configure/page.tsx stays thin; ConfigureRunView reads `pr` and `agents` from the address once as first values.
  3. Step 1: SelectInput inside a <label>, with an empty first option, all PRs that have an id, newest first. An unknown `pr` means none chosen.
  4. Step 2: "Pick a pull request first", or cards with a checkbox, name, description, "disabled", time and cost. The colours of the design are decoration.
  5. Totals next to the button with "—" and the number without an estimate. Existing merged warning (runReview.mergedWarning).
  6. States: loading without numbers; failed first load of PRs or agents with Retry; no PRs → link to the PR list; no agents → link to /agents.
done when:
  U4.1 The address goes on to the latest run, or to configure when id is null; an old cached id is not used (AC-15).
  U4.2 Without a PR: the message in place of the agents and a disabled button; after choosing one the agents appear; the order is that of the PR list (AC-2, AC-4).
  U4.3 `pr` and `agents` in the address are chosen, a disabled agent too; unknown ids are ignored (AC-16).
  U4.4 Totals follow the choice; failed estimates show "—" and the launch works; an estimated cost has "~" (AC-6, AC-7).
  U4.5 Launch opens the run; an error keeps PR and agents (AC-13). A closed PR shows the warning (AC-5).
  U4.6 The states of step 6; a failed refresh keeps the shown data and says so (AC-36, AC-38).
verify:
  cli typecheck; cli exec vitest run multi-agent/page multi-agent/configure; cli test
```

```
U5 — Results page   agent: implementer-frontend   wave: 2
depends_on: U2, U3
covers: AC-16, AC-18, AC-19, AC-20, AC-21, AC-22, AC-23, AC-25, AC-26, AC-28, AC-29, AC-30, AC-31, AC-32, AC-33, AC-34, AC-36, AC-37; Connections, Accessibility, Text
model: opus — many states of live data in two views
owns (create/modify):
  client/src/app/repos/[repoId]/multi-agent/[runId]/** [new, tests included]
  client/src/components/findings/FindingCard/** [new: moved here with its test], client/src/components/findings/index.ts [edit: named export]
  client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/** [removed by the move]
  client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel/FindingsPanel.tsx [edit: the import only]
  client/src/components/run-trace/RunTraceDrawer/{RunTraceDrawer.tsx,RunTraceDrawer.states.test.tsx} [edit: a running run, step 9]
  client/messages/en/runs.json [edit: page, column, tabs, conflicts]
reads (do not edit): the spec, client/INSIGHTS.md, everything U3 provides, client/src/lib/{format.ts,github-urls.ts,hooks/reviews.ts,hooks/smart-diff.ts,hooks/intent.ts,hooks/core.ts},
  client/src/components/agent-metrics/{RunStatusLabel,MetricsView,PeriodControl,styles.ts}, client/src/vendor/ui/{kit/Tabs.tsx,primitives/{CircularScore,Toggle,ErrorState}.tsx},
  $MAIN/my-learning/hw-07/design/{review-4-columns,review-5-tabs-detail}.png
provides: /repos/:repoId/multi-agent/:runId
consumes: useMultiAgentRun, useFindingAction, RunTraceDrawer, FindingCard, the contracts of U1
skills: —
steps:
  1. Move FindingCard, fix its imports. The title becomes a button with aria-expanded; the click bubbles to the header, so it toggles once.
  2. page.tsx thin; MultiAgentRunView holds the query, the states, the address and the header. Split into AgentColumns, AgentTabs, DisagreeBlock.
  3. View switch: `tertiary` buttons with aria-pressed (ghost ignores `active`). view and agent go into the address with router.replace. Tab labels hold the name, the score or the status.
  4. Order of the states: a 404 or another repo_id → "not found" with a link to Configure, also when older data is there; then `data`, with a notice if the last read failed; then the error of a first load with Retry; then placeholders.
  5. Columns scroll sideways in their own container with position: relative (hidden texts, client/INSIGHTS.md). A finding is a button that opens Tabs with that agent and the finding expanded and scrolled to; the finding id is in the card's key.
  6. Status as text; one polite live region names the agents and their status when one changes. Error text of a failed run or "no reason was saved".
  7. DisagreeBlock, first that applies: an agent running → later; fewer than 2 done → nothing to compare; no groups → no agent found a problem; only conflicts and none → they agree; else the groups. Always the number left out, if any.
  8. When an agent ends, invalidate reviews, pr-runs, smart diff and intent of the PR and call refreshPullsLists, as onRunDone of the PR page does.
  9. One drawer at a time, running={status === "running"}, findings only for a done agent and otherwise null. In RunTraceDrawer the `running` prop alone decides when the trace is read and what the subtitle says:
     useRunEvents says "not running" on its first render. After the end the streamed log stays until the trace is loaded.
  10. Rewrite the wrong texts in runs.json and delete the ones left unused.
done when:
  U5.1 Header: PR number and title, "N agents · parallel", time, cost with "~", runs without a cost, "PR intent is not included"; "—" for an unknown total time (AC-19, AC-31, AC-32).
  U5.2 Columns with every field of AC-20, "Deleted agent", failed with and without a reason, cancelled, running (AC-20, AC-22).
  U5.3 On a fake clock the second answer shows an ended agent without a reload, reading stops after the last one, and the status change is in the live region (AC-21).
  U5.4 Tabs: all fields of AC-23; click in Columns → the finding is open in Tabs; accept and dismiss send the right request and show in both views (AC-23).
  U5.5 A reload keeps view and agent; an unknown view gives Columns, an unknown agent the first tab (AC-18).
  U5.6 Block: each case of step 7, takes with severity, all titles, "did not flag" and "dismissed", the number left out, the switch off at first (AC-25, AC-26, AC-28 to AC-30).
  U5.7 Commit, "the PR has changed", "unknown"; none of them while an agent runs (AC-33).
  U5.8 View trace with the real hooks: while running one EventSource, the live log, "running" from the first render and no request to /runs/:id/trace; after the end the saved trace; closing it ends the stream (AC-34, Connections).
  U5.9 Loading without a digit; first error with Retry; a refresh that fails with 500 keeps the data, one with 404 shows "not found" with the link; "Configure run" has the PR and the agents that still exist (AC-16, AC-36, AC-37).
  U5.10 The moved card opens with Enter on its title and toggles once on click; the tests of the PR page pass. HTML in titles, names and errors is text.
verify:
  cli typecheck; cli exec vitest run "multi-agent/[runId]" findings FindingsPanel run-trace "[number]/page"; cli test
```

```
U6 — e2e flow   agent: main   wave: 2
depends_on: U3, U4
covers: AC-2, AC-14, AC-15
model: — (main session)
owns (create/modify): e2e/specs/10-multi-agent.flow.json [new]
reads (do not edit): e2e/specs/09-agent-performance.flow.json, e2e/AGENTS.md
provides / consumes: the menu item of U3, the page of U4
skills: —
steps: copy flow 09: root → /pulls → link "Multi-Agent Review" → wait for /multi-agent/configure → wait for "Pick a pull request first". The seed has no multi-agent run and no model is called. Write it after U4 is DONE.
done when: U6.1 the flow passes in scripts/e2e.sh, or in the workflow "e2e web" if agent-browser is not installed here; flows 01 to 09 still pass.
verify: the "E2e command" below, once, by the main session, after U4 and U5
```

```
U7 — Documentation   agent: doc-writer   wave: 3
depends_on: PASS of plan-verifier
covers: — documentation of finished behaviour
model: sonnet — short additions to existing pages
owns (create/modify): README.md, server/README.md, client/README.md, e2e/README.md [edit]
reads (do not edit): the spec, this plan, the changed code
provides / consumes: —
skills: —
steps: feature bullet and the M7 row in README.md (memory is still missing there); routes, parallel run and grouping rules in server/README.md; the three addresses and the moved FindingCard in client/README.md; flow 10 in e2e/README.md. Not TESTING.md (Q7).
done when: U7.1 every named route, file and function exists. U7.2 The limits are written down: comparison by words, failed runs without a known cost, unknown commit for stored files.
verify: grep each named path and symbol
```

**Shell setup** (for every unit; it starts nothing)
```bash
ROOT=$(git worktree list --porcelain | sed -n 's/^worktree //p' | grep '/devdigest-review$')   # the worktree of this feature
MAIN=$(git worktree list --porcelain | sed -n '1s/^worktree //p')                               # main checkout: read only
NODE_BIN="$HOME/.nvm/versions/node/v24.22.2/bin"
export PATH="$NODE_BIN:$PATH" pnpm_config_verify_deps_before_run=false
srv()   { (cd "$ROOT/server" && /opt/homebrew/bin/pnpm "$@"); }
cli()   { (cd "$ROOT/client" && /opt/homebrew/bin/pnpm "$@"); }
onion() { (cd "$ROOT" && "$NODE_BIN/node" .agents/skills/onion-architecture/scripts/check-onion.mjs); }
itenv() { ( export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock" TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true; "$@" ); }
```

**E2e command** (main session only, once per check). Stop this worktree's web on 3200 first, because both would use `client/.next`. It has its own ports, because feature B may run it too.
```bash
(cd "$ROOT" && PATH="/tmp/pnpm-bin:$PATH" E2E_PG_CONTAINER=devdigest-e2e-review E2E_PG_PORT=5434 E2E_API_PORT=3211 E2E_WEB_PORT=3210 ./scripts/e2e.sh)
```
`srv typecheck` may report exactly one error, `allowEnvironment` in `server/src/adapters/git/simple-git.ts`. It hides the second half of the script (`&&`), so also run `srv exec tsc --noEmit -p tsconfig.test.json`. Never run an install.

### Execution order

| Wave | Units in parallel | Why this order |
|---|---|---|
| 0 | U1 `implementer-backend` | contract, migration and launch come first |
| 1 | U2 `implementer-backend` · U3 `implementer-frontend` | both need only U1; no shared files |
| 2 | U4 `implementer-frontend` · U5 `implementer-frontend`, then U6 `main` | two pages with separate files on the parts of U3; the flow needs U4 |
| 3 | U7 `doc-writer` | only after `plan-verifier` says `PASS` |

**Before wave 0, main session**
1. Create the worktree from `main` after the agent-runner PR, with the cloned `node_modules`.
2. Make `devdigest_review` as a copy of `devdigest`, so live checks have real PRs and past runs. This only reads the source: `docker exec devdigest-postgres sh -c 'createdb -U devdigest devdigest_review && pg_dump -U devdigest devdigest | psql -q -U devdigest -d devdigest_review'`.
3. Copy the clone folder (`cp -cR`), because the API may fetch in it. Set `clone_path` in `devdigest_review` to the copy.
4. `server/.env`: `DATABASE_URL` of `devdigest_review`, `API_PORT=3201`, `WEB_PORT=3200`, `DEVDIGEST_CLONE_DIR`. `client/.env`: `NEXT_PUBLIC_API_BASE=http://localhost:3201`. Start with `srv dev` and `cli exec next dev -p 3200`, not `scripts/dev.sh`. The secrets file is shared: do not save keys in Settings.

**After wave 0:** check that `DATABASE_URL` names `devdigest_review`, then `srv db:migrate`. After each wave: typecheck of both packages, `cli test`, sync check.

**Similarity check, after wave 1** (main session, no model call; information only, it does not block U2):
1. Read findings from `devdigest` with `PGOPTIONS='-c default_transaction_read_only=on'`: PR, run, agent, file, lines, category, title. Save them as JSON in the session's scratchpad.
2. A throwaway script there, run with `$ROOT/server/node_modules/.bin/tsx`, imports `grouping.domain.ts`. It lists pairs of different agents on one PR with the same file and a shared line: both titles, categories, similarity, linked or not. Old runs have no saved commit, so take pairs of runs that started close together first: they most likely saw the same code.
3. Mark up to 30 pairs by hand as same or different problem. Include every pair linked only by the title and pairs between 20% and 40%.
4. Write the counts and typical wrong pairs into this plan; with few pairs, say that the limit is still untested. If the result is clearly bad, the main session decides before wave 2 whether the rule goes to `spec-creator` (D18). Otherwise the work goes on.

**Result, 2026-12-26:** 200 saved findings gave 145 different pairs on the same lines: 103 linked, 42 not. Every pair at 40% or more is the same problem. Read by eye, about 5 linked pairs are wrong, for example "per-blog database queries" with "missing formula injection protection" at 33%, and two pairs joined only by the category. The missed ones are mostly the same problem under different categories in other words ("visitorKey" against "visitor key"). The limit of 30% stays.

**Reviews start after wave 2** (U4, U5, U6): `architecture-reviewer` with `model: opus` (new module, new queries) and the bug review → fixes → live check → `plan-verifier` → U7. Ask the bug review to look at the end-run transaction, cancelling, and the refresh between the pages. No `test-writer-*` units.

**Commits and merge:** never commit `simple-git.ts`. Merge order as in the spec; B makes its migration only after A is merged. The dev database `devdigest` needs migration 0018 once the main checkout is updated; without it the run history of a PR fails there.

**Live check** (API 3201, web 3200, paid runs on a cheap model)

| # | Steps | Expected | AC |
|---|---|---|---|
| L0 | Run one agent on a PR with a clone, look at `commit_sha` | the head of the PR. If it is null, the older simple-git may reject the options: apply the local patch of `simple-git.ts` from the main checkout, uncommitted, and repeat | 33 |
| L1 | PR page → Run Review → three agents → run | results page opens; all three are running at once; each result appears without a reload; the PR page has the link | 1, 11, 13, 17, 21 |
| L2 | Add a temporary agent with a model name that does not exist, run it with two good ones | one failed column with the reason, two results, "1 left out" | 12, 22, 26 |
| L3 | Both views, both designs next to it; click a finding; accept one, dismiss one; reload | open in Tabs; decisions in both views and in the groups; the view and agent stay | 18, 20, 23, 29 |
| L4 | Read the block, "Show only conflicts" | groups match the findings by eye; the order of AC-27 | 24 to 28, 30 |
| L5 | View trace while running and after | one `events` request, live log, then tokens, cost and prompt | 34 |
| L6 | Restart the own API (3201) during a run; run demo PR #482; start three agents and send `POST /runs/:id/cancel` for one of them during its model call; start one agent and press Cancel on the PR page (that button cancels every live run) | failed, total "—"; commit unknown; the one is cancelled and still cancelled after a minute, the other two finish; the single one is cancelled | 12, 22, 31, 33 |
| L7 | Menu item, Configure without a PR, "Configure run", 11 agents checked | as in the ACs | 2 to 7, 14 to 16 |
| L8 | Keyboard only; 1000 px and wide; 8 or more columns; light and dark | all actions work; columns scroll inside; `document.documentElement.scrollHeight === innerHeight` | 20, Accessibility |

**AC-35, main session, after L8:** one PR with a clone, one commit, one model for all three agents, PR intent ready. Order: 1, 3, 1, 3, 1, 3 agents, where the single agent is one of the three. Nothing else runs on the stack. From `agent_runs` and `multi_agent_runs` take the input and output tokens, cost and total time of each launch. Add the table and the ratios to `docs/retros/ledger.md` as its own section, with the PR, commit and model.

### Test plan
- **Server unit:** `run-executor-parallel`, `multi-agent-domain` [new].
- **Server integration:** `multi-agent-launch.it`, `multi-agent.it` [new]; `reviews.it` unchanged and passing.
- **Client:** new tests for the hooks, `agent-picker`, `PrDetailHeader`, `pulls-order`, the menu address, Configure and the results page; changed ones for `RunReviewDropdown`, `nav`, `finding-action`, `delete-review`, the PR page, `FindingCard` (moved) and the trace drawer.
- **e2e:** flow 10 [new]. **Seed:** unchanged.
- **Final full check:** `srv typecheck` and the test config; `itenv srv test`; `onion`; `cli typecheck`; `cli test`; `bash "$ROOT/scripts/check-shared-sync.sh"`; `npm run typecheck` and `npm test` in `mcp/`; the e2e command. CI only: `next build`.
- **Invariants:** no change in `reviewer-core/`, `mcp/`, `agent-runner/`, `server/src/adapters/`, `server/src/platform/`, `eval-ci.ts` or any `ci/` folder.

### Cross-model review
Codex CLI 0.180.0, model `gpt-6.3-astra`, read-only and static, 2026-12-26. Verdict: "not ready", 11 findings, 2 blockers. The planner checked each one in the code. No finding needs a spec change, and none is open.

| # | Severity | Problem | Result | Evidence and reason | Settled in |
|---|---|---|---|---|---|
| X1 | blocker | A cancel during saving can be overwritten with `done` | accepted | `run-executor.ts:297-322` saves the review, findings and status in separate statements; `completeAgentRun` has no status condition (`run.repo.ts:189-204`). One transaction now locks the running row and saves all of it. The second cancel check becomes unnecessary | D5, D7, U1 steps 4 and 7, U1.10 |
| X2 | blocker | A failed trace save turns a finished run into `failed` | accepted | The trace is saved after `done` (`run-executor.ts:322,381`), and the outer catch ends the run again with zeroes (`:392-401`). An ended run can no longer change, and a trace error is handled on its own | D5, D7, U1 step 7, U1.9 |
| X3 | should-fix | Deleting a running agent run leaves no end time, or an orphan review | accepted | `deleteAgentRun` is two separate statements (`run.repo.ts:84-90`), and `reviews.run_id` has no foreign key (`schema/reviews.ts:30`). The end time is set only if the deleted run was `running`: after a restart it must stay unknown (AC-31) | Q4, D5, U1 step 4, U1.10 |
| X4 | should-fix | Upper and lower case of one UUID count as two agents | accepted | `z.string().uuid()` accepts both spellings and does not change them | D2, U1 step 2, U1.6 |
| X5 | should-fix | Cached data hides a run that was deleted | accepted | TanStack Query keeps the old data after a failed read, so an interval based on that data would continue; `staleTime` is 30 s (`providers.tsx:29`) | U3 step 1, U3.6, U5 step 4, U5.9 |
| X6 | should-fix | The PR page cannot cancel one agent of several | accepted | `FindingsTab.tsx:44-46` cancels every live run. Only the check was wrong: the spec keeps cancelling as it is | L6 |
| X7 | should-fix | The drawer asks for the trace of a run that has just started | accepted | `useRunEvents` starts with `running=false` (`reviews.ts:193`), so the first render enables the trace query (`RunTraceDrawer.tsx:49-50`). No page passes `running` today, so no test showed it | U5 step 9, U5.8 |
| X8 | should-fix | "4xx" can pass for the wrong reason; the launch limit is not tested | accepted | The limiter is only left out for `nodeEnv === 'test'` (`app.ts:109`), so a test can build the app with another value | U1.6, U1.11 |
| X9 | should-fix | Two launches with the same start time have no real order | partly | The order of two launches is their `ran_at`; the parent insert is the first statement of its transaction. Equal values need the same microsecond, and then neither launch is later. A new sequence column would not help the user. The id keeps the answer stable. Tests for overlapping and equal times are added | U2 step 6, U2.6 |
| X10 | minor | The similarity check is a stricter gate than the spec | accepted | AC-24 sets the rule, not an error rate. The check is now information only. A clearly bad result is still reported before wave 2 | D18, "Similarity check" |
| X11 | minor | Every unit would start the e2e stack | partly | True for the block as written. The fix is the split into setup and e2e command; "once, by the main session" was already U6 | "Shell setup", "E2e command" |

### Coverage

| AC | Units | How it is verified |
|---|---|---|
| AC-1 | U3 | U3.1, U3.8; live check: L1 → the list of the design |
| AC-2 | U4, U6 | U4.2; flow 10 |
| AC-3 | U3, U4 | U3.1, U4.3 |
| AC-4 | U3, U4 | U3.2, U4.2; live check: L7 → limit text at 11 |
| AC-5 | U3, U4 | U3.4, U4.5 |
| AC-6 | U2, U3, U4 | U2.8, U4.4 |
| AC-7 | U3, U4 | U3.3, U4.4 |
| AC-8 | U1 | U1.5 |
| AC-9 | U1 | U1.6 |
| AC-10 | U1 | U1.5, U1.8 |
| AC-11 | U1 | U1.2; live check: L1 → all running at once |
| AC-12 | U1 | U1.3, U1.9; live check: L2 → two results saved; L6 → the other two finish |
| AC-13 | U3, U4 | U3.4, U4.5 |
| AC-14 | U3, U6 | U3.7; flow 10 |
| AC-15 | U2, U4, U6 | U2.6, U4.1; flow 10 |
| AC-16 | U4, U5 | U4.3, U5.9; live check: L7 → PR and agents chosen |
| AC-17 | U2, U3 | U2.6, U3.5 |
| AC-18 | U5 | U5.5; live check: L3 → reload keeps both |
| AC-19 | U5 | U5.1 |
| AC-20 | U2, U5 | U2.6, U5.2; live check: L8 → columns scroll inside |
| AC-21 | U3, U5 | U3.6, U5.3; live check: L1 → no reload needed |
| AC-22 | U1, U2, U5 | U1.3, U1.9, U1.10, U2.6, U5.2; live check: L2, L6 → failed, not running |
| AC-23 | U3, U5 | U3.6, U5.4; live check: L3 |
| AC-24 | U2 | U2.1; live check: L4 (the similarity check is extra information) |
| AC-25 | U2, U5 | U5.6 |
| AC-26 | U2, U5 | U2.2, U2.3, U5.6; live check: L2, L4 |
| AC-27 | U2 | U2.3; live check: L4 |
| AC-28 | U5 | U5.6 |
| AC-29 | U2, U5 | U2.4, U5.6; live check: L3 |
| AC-30 | U5 | U5.6 |
| AC-31 | U1, U2, U5 | U1.7, U1.10, U2.5, U5.1; live check: L6 → "—" |
| AC-32 | U2, U5 | U2.5, U5.1 |
| AC-33 | U1, U2, U5 | U1.4, U2.7, U5.7; live check: L0, L6 |
| AC-34 | U5 | U5.8; live check: L5 |
| AC-35 | main session | live check: the AC-35 procedure → six rows and the ratios in the ledger |
| AC-36 | U4, U5 | U4.6, U5.9 |
| AC-37 | U2, U3, U5 | U2.6, U3.6, U5.9 |
| AC-38 | U4 | U4.6 |

Non-functional: LLM cost → U1.8, U2.8. Connections → U5.8, L5. Security → U1.6, U1.11, U2.6. Accessibility → U3.8, U5.3, U5.10, L8. Compatibility → U1.1, U1.5. Text → U3.8, U5 step 10.

### Risks & mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Up to 10 model calls at once hit a provider limit | some agents fail | failures are isolated and shown; L1 and L2 show it early |
| The 30% rule joins different problems or misses the same one | wrong groups | all original titles stay visible (AC-26); the similarity check shows how often it happens |
| Older simple-git in the worktree makes `git diff` fail without a message | every commit "unknown" | L0 before the other live checks |
| Completing, cancelling and deleting meet at the same moment | no total time, or a cancelled run with a result | one transaction with row locks (D5), repeated tests U1.7 and U1.10 |
| `U1` is late and everything waits | longer total time | U2 and U3 can be prepared, but start only after its DONE |
| A and B change the same file | conflict at merge | Q7 and the spec's table; compare `git diff --name-only` of both branches before merging B |
| A worktree command reaches the main database | user data changed | own `.env`, a check of `DATABASE_URL` before `db:migrate`, read-only session for the similarity check |

### Open questions
- `TESTING.md` needs lines about the new tests. The main session adds them after B is merged, or extends the spec's list of shared files.
- Migration 0018 on the user's database `devdigest`: the main session runs it only with the user's OK, or leaves it as a step for the user.
- If the similarity check has too few pairs to say anything, the main session may repeat it on the runs of the live check.

### Sources read
- **Reused from the caller:** facts about `executeRuns`, `runOneAgent`, `RunBus`, `RunLogger`, the DB pool, `reapStaleRuns` and migration 0017; all except `RunLogger` were also seen in the code.
- **Rules:** `AGENTS.md`, `AGENTS.local.md`, `AGENTS.md` of `server`, `client`, `reviewer-core` and `e2e`; `INSIGHTS.md` of `server`, `client` and `e2e`; `TESTING.md`, `specs/README.md`, `.agents/skills/run-plan/SKILL.md`, `.agents/skills/pr-self-review/routing.json`, `check-onion.mjs`; the skills onion-architecture and frontend-architecture.
- **Spec and design:** SPEC-08, the SPEC-06 plan (format, commands), SPEC-06 by search, `my-learning/hw-07/{task,decisions}.md`, designs review-1, 3, 4 and 5 (review-2 was not opened; U4 reads it).
- **Server:** `modules/reviews/{routes,service,repository,run-executor,diff-loader,helpers}.ts`, `modules/reviews/repository/run.repo.ts`, `modules/agent-performance/{routes,service,repository}.ts`, `modules/index.ts`, `platform/{container,sse,price-book,config}.ts`, `db/schema.ts`, `db/schema/{runs,reviews}.ts`, `vendor/shared/contracts/{observability,review-api,findings,platform}.ts`; by search: `simple-git.ts`, `mocks.ts`, `seed.ts`, `repo-intel`, `vendor/shared/index.ts`, other schemas.
- **Server tests:** `reviews.it`, `run-executor-context`, `helpers/runs.ts`; in part `run-executor-intent`, `phase1-hardening`.
- **reviewer-core and mcp:** `reviewer-core/src/review/run.ts` lines 95-284; `mcp/src/{api-client,run-review,tools}.ts` by search.
- **Client:** `lib/{api,format}.ts`, `lib/{providers,repo-context}.tsx`, `lib/hooks/{reviews,core,agents,agent-performance,trace,index}.ts`, `lib/hooks/{finding-action,delete-review}.test.tsx`, `pulls/{page.tsx,helpers.ts}`, `pulls/[number]/{page.tsx,page.test.tsx}`, `RunReviewDropdown`, `PrDetailHeader`, `FindingCard` with its test, `FindingsPanel`, `RunTraceDrawer` with `RunTraceDrawer.states.test.tsx`, `components/findings/index.ts`, `components/agent-metrics/{CostValue,RunStatusLabel,MetricsView,PeriodControl}`, `components/app-shell/{AppShell.tsx,helpers.ts,helpers.test.ts,hooks/useShellCommands.ts}`, `vendor/ui/{nav.ts,nav.test.tsx}`, `vendor/ui/kit/{Dropdown,Checkbox,Tabs,SearchableSelect,SelectInput,types}`, `vendor/ui/primitives/{Toggle,CircularScore}.tsx`, `messages/en/{runs,prReview,shell}.json`; by search: `i18n/request.ts`, `icons.tsx`.
- **e2e, scripts, docs:** flow 09, `scripts/{dev,e2e}.sh`, `scripts/check-shared-sync.sh` by search, `docs/retros/ledger.md`, the READMEs by search.
- **Web:** none.
