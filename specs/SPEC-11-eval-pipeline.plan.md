# Plan: Eval Pipeline for reviewer agents | Spec: SPEC-11 | Mode: multi-agent
File: specs/SPEC-11-eval-pipeline.plan.md

### Summary
The pure scoring function, the contracts and the schema come first. A new server module `evals` then owns cases, launch and execution: a launch saves the run, its snapshot and one row per trial in one transaction, and a background executor works only from that snapshot. A second, read-only module `eval-views` turns saved runs into the dashboard, history, details and comparison. The client gets one case form, one set of run components, two `/eval` pages and the Evals tab. What and why: [SPEC-11](SPEC-11-eval-pipeline.md).

### Basis
`specs/SPEC-11-eval-pipeline.md`, Status: approved (2026-12-27, by the main session under the user's delegation), no `[NEEDS CLARIFICATION]`. It can be built as written; no blocking contradiction found. Work starts from `main` after the SPEC-10 PR is merged.

### Decisions

**Decisions taken by the planner.** The user delegated all answers of this night to the main session, and the main session asked the planner to choose. These are the planner's recommendations, not the user's words.

| # | Question | Chosen | Reason |
|---|---|---|---|
| P1 | "expected N findings, got M" (AC-16) with several trials | N = number of `must_find`; M = kept findings, shown as a range when trials differ ("got 1–2") | one number would hide the spread |
| P2 | Severity and category of a case with several expectations (AC-16) | those of its first `must_find`, else of its first expectation | one row has room for one label |
| P3 | An accepted finding on a hunk that only deletes lines (AC-14) | the "new side" is the real new-side lines of the hunks, and for a hunk that only deletes lines its declared start line, as in the grounding gate | otherwise the gate keeps a finding that could never become a case |
| P4 | Is a case "incomplete" while its first run is still going (AC-17)? | only ended runs count for the last result; the page shows "running" separately | avoids a false "incomplete" |
| P5 | "Run all agents": agents without cases | listed as skipped with the reason "no cases" | AC-26 refuses them too, and silence would look like a bug |
| P6 | Name of a case made from a finding | prefilled with the finding's title, editable | the name is required (AC-14), and nothing is stored before Save |
| P7 | Where run details and the comparison open | in a drawer over the page, also in the Evals tab | both places need them, and one component serves both |
| P8 | A saved case whose run is refused (AC-19) | the form stays open as a saved case and shows the reason | a second Save must not create a second case |
| P9 | A click on "Turn into eval case" while the case already exists in another tab | the form opens the existing case; a late save gets 409 with a link to it | AC-8 |
| P10 | Cost of `failed` and `cancelled` runs | shown, because it was paid; only metrics and passed cases are "—" | AC-44, AC-51 |

**Technical decisions**
- **D1** *from code* — Two generated migrations, not one: 0020 only drops, 0021 only adds. `drizzle-kit generate` asks interactively about renames when one table loses and gains columns, and an agent has no terminal. Both tables are unused.
- **D2** *from code* — `eval_cases` gets `agent_id` with `on delete cascade`. The present `owner_id` has no foreign key (`db/schema/eval.ts:13`), so AC-77 would need code. Skill-owned cases are a Non-goal, so `owner_kind`, `owner_id` and `input_files` go away.
- **D3** *from spec* (AC-20, AC-33, AC-54) — One `eval_run_results` row per trial is inserted at launch as `waiting`. Progress, cost, dropped citations and "not started" are read from these rows and never stored twice.
- **D4** *from spec* (AC-38 to AC-43) — The score of a `done` or `partial` run is saved in `eval_runs.score` with `scoring_version`. `running`, `failed` and `cancelled` runs have `null`. Details per trial are calculated by the same pure function when read.
- **D5** *from code* — One launch per agent is enforced by a partial unique index on `agent_id` where `status = 'running'`. The launch transaction is `repeatable read`, so all reads see one moment. A plain insert is used: `on conflict do nothing` fails there with a serialization error. Launches also go through one queue of the process (concurrency 1), so none takes its snapshot before an earlier one has committed. With the index alone, two different contents could get the same dataset version.
- **D6** *from code* — The unique-violation code is read from `err.code` and from `err.cause.code`. This machine has drizzle-orm 0.38.4, CI has 0.45, which wraps driver errors. One helper, tested with both shapes.
- **D7** *from code* — A run ends once: every end is an update with `where status = 'running'`, as in `run.repo.ts:320`. A trial result is saved in a transaction that first locks the run row while it is `running`; otherwise the result is dropped (cancel, delete, late answer).
- **D8** *from spec* (AC-32, AC-77) — Before each trial starts, the executor reads the run's status from the database. So deleting the agent needs no signal: a trial that has started may end, and its result is dropped. Cancel first marks the run in memory, then updates the database; checkCancelled reads this mark directly before every model call, the first one included.
- **D9** *from spec* (AC-27) — One `PQueue({ concurrency: 4 })` belongs to the executor, which exists once per app. Each run feeds it through at most 4 workers, so a large run does not block a small one. Trial order: trial 1 of all cases, then trial 2.
- **D10** *from code* — Restart recovery of eval runs is called in `server.ts` before `listen`, not in `app.ts`. Unit tests call `buildApp` with the dev `DATABASE_URL` (`test/routes-smoke.test.ts:11`, `platform/config.ts:1`), and the SPEC-10 push hook runs them: in `app.ts` every push would end a live eval run as "server restarted". The service also runs recovery once before its first launch, so a failed attempt at the start does not block launches for good.
- **D11** *from code* — `parseUnifiedDiff` moves unchanged to `vendor/shared/diff-parser.ts`; `adapters/git/diff-parser.ts` re-exports it. The application layer may not import `adapters/`, and the form needs the same parser as the API.
- **D12** *from code* — The checks of AC-14 are one pure function in `vendor/shared/eval-rules.ts`, used by the API, the form and the test of the curated set. Files that the client imports at run time may have only type imports: Next cannot resolve `./x.js` there (client/INSIGHTS.md, 2026-12-05). For the same reason `knowledge.ts` stays free of imports of its neighbours.
- **D13** *from spec* (AC-24) — `taskLine` of an ordinary review is reused with `{ number: 1, title: 'Pull request', author: 'a contributor' }`. Only its parameter type becomes smaller; its text does not change. The neutral words do not mention an eval.
- **D14** *from spec* (AC-28) — Content key = SHA-256 of the diff, title, description and the sorted type, file and lines of the expectations. Dataset key = SHA-256 of the sorted content keys.
- **D15** *from code* — "Make vN current" is a server route that reads the snapshot and calls `AgentsService.update`. The client sends no prompt. Seeded agents have no `agent_versions` row for v1; the run's snapshot still has that prompt.
- **D16** *from code* — A new `TrendChart` in inline SVG. The vendor `LineChart` turns missing values into 0 and has no tooltip. The vendor `Sparkline` divides by zero for one point, so it is drawn only from two known values on.
- **D17** *from code* — A finding's form is opened by the panel, not inside the card, and goes to `document.body`: an accepted or dismissed card has `opacity: 0.6` (`FindingCard/styles.ts:24`), which a dialog inside it would inherit.
- **D18** *from code* — `lineDiff` moves from the Skills page to `client/src/lib/line-diff.ts`, because a second route needs it. `PeriodQuery` moves from `agent-performance/routes.ts` to `_shared/period.ts` for the same reason.
- **D19** *assumption* — Views are refreshed by reading the same view every 2 seconds while it contains a running run. A detail with full diffs is read when opened and again at the end, not every 2 seconds.
- **D20** *assumption* — The dashboard sparkline uses the last 20 `done` runs of an agent.
- **D21** *from code* — `verify:l06` has its own Vitest config. Its setup file makes `net.Socket.prototype.connect` throw: the OpenAI SDK here does not use the global `fetch` (server/INSIGHTS.md, 2026-12-25), so a fake `fetch` would prove nothing. It also records each attempt and fails the test in a global `afterEach`, because the executor and the engine catch errors.
- **D22** *from code* — `verify:l06` includes `test/eval-*.test.ts` and excludes `*.it.test.ts`, so every later unit test with that name is covered without another edit.
- **D23** *from the live check* — Each model call of a trial has its own limit: 3 minutes, and one more attempt. In the first two live runs 2 of 60 calls hung: the 90 seconds of the SDK cover only the time until the answer starts. Without the second attempt most runs of 50 trials would be `partial`, and AC-62 gives no changes for those. The longest real answer took 73 seconds. After the second limit the trial is `failed` (AC-30, AC-31), its cost is incomplete, and its place is free; a cancel frees the place at once. The OpenAI and Anthropic adapters stop waiting after 60 seconds themselves; that also counts as no answer and gets the second attempt. An abandoned call cannot be aborted (the provider contract has no signal), so it may still be billed; its cost is shown as not fully known.

### Design

**Data** — `server/src/db/schema/eval.ts`, two generated migrations, no backfill (both tables are empty):

| Table | Leaves (0020) | Stays | New (0021) |
|---|---|---|---|
| `eval_cases` | `owner_kind`, `owner_id`, `input_files` | `id`, `workspace_id`, `name`, `input_diff` (now not null), `input_meta`, `expected_output`, `notes` | `agent_id` → agents, cascade · `finding_id` → findings, set null, unique · `created_at` · index on `agent_id` |
| `eval_runs` | `case_id`, `actual_output`, `pass`, `recall`, `precision`, `citation_accuracy`, `duration_ms`, `cost_usd` | `id`, `ran_at` | `workspace_id`, `agent_id` (both cascade) · `kind` (`full`, `case`) · `status` · `reason` · `error` · `finished_at` · `agent_version` · `config` · `cases` · `dataset_version`, `dataset_key` (null for a case run) · `trials` · `scoring_version` · `score` · index on `(workspace_id, ran_at)` and `(agent_id, ran_at)` · unique `agent_id` where `status = 'running'` |
| `eval_run_results` (new) | | | `run_id` → eval_runs, cascade · `case_id` without a foreign key · `trial` · `status` (`waiting`, `done`, `failed`) · `content_key` · `findings` · `dropped` · `passed` · `error` · `duration_ms` · `cost_usd` · `cost_estimated` · `cost_incomplete` (a call of the trial has no known cost) · primary key `(run_id, case_id, trial)` · index on `case_id` |

**Contracts** — canonical in `server/src/vendor/shared`, byte-identical copy in `client/`. `EvalOwnerKind`, `EvalPerTrace` and `EvalRunResult` are used nowhere and leave.
```ts
// contracts/knowledge.ts (no imports of neighbours)
EvalExpectation   = strict { type: 'must_find'|'must_not_flag', file, start_line, end_line, severity?, category?, title? }
EvalCaseMeta      = { title|null, description|null }
EvalCase          = { id, agent_id, finding_id|null, name, input_diff, input_meta, expected_output: EvalExpectation[], notes|null }
EvalRun           = { recall|null, precision|null, citation_accuracy|null, traces_passed, traces_total,
                      spread: { recall, precision, citation_accuracy: [lowest, highest]|null } | null }   // null for 1 trial
// contracts/eval-ci.ts
EvalCaseInput     = { name, input_diff, input_meta, expected_output, notes?, finding_id? }
EvalCaseDraft     = { finding_id, case_id|null, agent_id|null, decision: 'accepted'|'dismissed', diff_missing } + the fields of EvalCaseInput
EvalRunStatus     = 'running'|'done'|'partial'|'failed'|'cancelled'
EvalRunReason     = 'cost_limit'|'failures_in_a_row'|'trials_failed'|'cancelled'|'server_restarted'|'internal_error'
EvalConfig        = { provider, model, strategy, system_prompt, skills: { id, name, text }[] }
EvalCaseSnapshot  = { case_id, content_key, name, input_diff, input_meta, expected_output }
EvalScore         = EvalRun + { cases: { case_id, content_key, name, state, passed_trials }[] }
EvalRunRecord     = { id, agent_id, agent_name, kind, status, reason|null, error|null, ran_at, duration_ms|null, provider, model,
                      agent_version, dataset_version|null, scoring_version, trials, trials_total, trials_finished, trials_failed,
                      dropped_citations, cost_usd|null, cost_estimated, trials_without_cost, score: EvalRun|null }
EvalCaseSummary   = { id, name, severity|null, category|null, expected, is_empty, got: [lowest, highest]|null,
                      state: 'passed'|'failed'|'incomplete'|'never_run', changed, last_run_id|null }
EvalEstimate      = { avg_trial_cost_usd|null, estimated }
EvalTrendPoint    = { run_id, ran_at, recall|null, precision|null, citation_accuracy|null, model, agent_version, dataset_version,
                      cost_usd|null, cost_estimated, trials, break_before: 'dataset'|'scoring'|null }
EvalAlert         = { metrics: { metric, points }[], from_version, to_version, cases: string[] }
EvalAgentView     = { agent, period|null, cases: EvalCaseSummary[], cases_passed, estimate, running: EvalRunRecord|null, has_runs,
                      runs: EvalRunRecord[], current: EvalRunRecord|null, delta|null, trend, alert|null, config_changed }
EvalDashboard     = { agents: { agent, cases_total, estimate, latest_done|null, newest|null, recall: number[] }[], runs, has_more }
EvalCaseView      = { case: EvalCase, last_result: { run_id, ran_at, changed, result: EvalCaseResult }|null }
EvalCaseResult    = { case: EvalCaseSnapshot, exists, state, passed_trials, trials: EvalTrialResult[] }
EvalTrialResult   = { trial, status, passed|null, expectations: ('found'|'missed'|'flagged'|'not_flagged')[],
                      findings: { finding, match: 'correct'|'wrong'|'unlabelled' }[], dropped: { finding, reason }[],
                      error|null, duration_ms|null, cost_usd|null, cost_estimated, cost_incomplete }
EvalRunDetail     = { run: EvalRunRecord, config: EvalConfig, cases: EvalCaseResult[] }
EvalComparison    = { left, right: { run, config, differs_from_agent, skills_differ_from_agent }, reasons: ('dataset'|'scoring'|'incomplete')[], delta|null,
                      changed_fields, skill_changes: { name, change: 'added'|'removed'|'moved'|'text' }[], only_skills_changed,
                      cases: { name, left|null, right|null, changed, in_both }[] }
```
`vendor/shared/eval-rules.ts`: `EVAL_LIMITS`, `checkEvalCase(input, newSide) → EvalCaseProblem[]` (codes `name_empty`, `diff_too_large`, `diff_unreadable`, `forbidden_characters`, `diff_without_hunks`, `too_many_expectations`, `lines_reversed`, `outside_diff`, `contradiction`, the last three with the row index). `vendor/shared/diff-parser.ts`: `parseUnifiedDiff`, `newSideLines(raw) → { files: Map<path, Set<line>>, unreadable }`.

**API** — workspace scoped; anything not in the workspace is 404 (AC-76).

| Route | Module | Answers |
|---|---|---|
| `GET /findings/:id/eval-draft` | evals | `EvalCaseDraft`; 409 `finding_undecided` |
| `GET /pulls/:id/eval-cases` | evals | `{ finding_id, case_id }[]` |
| `POST /agents/:id/eval-cases`, `PUT` and `DELETE /eval-cases/:id` | evals | the case; 422 `invalid_eval_case` with `problems`; 409 `eval_case_limit`, 409 `finding_has_case` with `case_id` |
| `POST /agents/:id/eval-runs` `{ trials: 1\|3\|5 }`, `POST /eval-cases/:id/run` | evals | 201 `{ run_id }`; 409 `eval_run_refused` with `reason`: `no_cases`, `run_in_progress`, `no_api_key` |
| `POST /eval/runs` `{ trials }` | evals | `{ started, skipped }`, each with the agent, skipped ones with the reason |
| `POST /eval-runs/:id/cancel`, `POST /eval-runs/:id/make-current` | evals | `{ ok }`; the agent |
| `GET /eval/dashboard?limit=` | eval-views | `EvalDashboard` |
| `GET /agents/:id/evals` with or without the period query of SPEC-06 | eval-views | `EvalAgentView`; without a period: all runs |
| `GET /eval-cases/:id`, `GET /eval-runs/:id`, `GET /eval-runs/compare?a=&b=` | eval-views | `EvalCaseView`, `EvalRunDetail`, `EvalComparison` |

The three launch routes share one limit of 10 per minute (one `app.rateLimit()` handler; `groupId` alone still counts per route with the in-memory store).

**Core/pipeline** — No change in `reviewer-core/`. A trial = `reviewPullRequest` with `systemPrompt`, `model`, `strategy`, `skills`, the parsed diff, `prDescription` (title as the first line) and the neutral `task`, nothing else.

**UI**

| Address | Shows |
|---|---|
| `/eval` | all agents, runs of all agents, "Run all agents" |
| `/eval/:agentId?period=…` | one agent: cards, banner, trend, runs of the period |
| `/agents/:id?tab=evals` | tiles, cases, history, comparison |

Strings: new `evalCase.json` (form, finding button), new `evalRuns.json` (shared run parts), `eval.json` (the two pages, rewritten), `agents.json` (new block `evals`). `shell.json` already has the menu label, and `activeKeyFor` already knows `/eval`.

### Work units

Paths are relative to the repo root. Every unit first runs "Shell setup" below. No unit runs an install, `db:migrate`, `db:seed`, the e2e script or a git command that changes something. Never touch `.gitignore`, `docs/retros/ledger.md` or `server/src/adapters/git/simple-git.ts`.

```
U1 — Scoring, contracts, shared rules, schema   agent: implementer-backend   wave: 0
depends_on: —
covers: AC-14 (rules), AC-28 (content key), AC-36 to AC-44, AC-70 (script, copies, network guard); Compatibility
model: opus — the scoring rules, the contract and the schema everything else builds on
owns (create/modify):
  server/src/modules/evals/{scoring.domain,content.domain,constants}.ts [new]
  server/src/modules/evals/routes.ts, server/src/modules/eval-views/routes.ts [new: empty plugins], server/src/modules/index.ts [edit: both]
  server/src/vendor/shared/{eval-rules,diff-parser}.ts [new], server/src/vendor/shared/index.ts [edit], server/src/adapters/git/diff-parser.ts [edit: re-export only]
  server/src/vendor/shared/contracts/{knowledge,eval-ci}.ts [edit]
  client/src/vendor/shared/** [byte-identical copy]
  server/src/db/schema/eval.ts, server/src/db/schema.ts [edit]
  server/src/db/migrations/0020_*.sql, 0021_*.sql, server/src/db/migrations/meta/* [only by db:generate]
  server/package.json [edit: verify:l06], server/vitest.l06.config.ts [new], server/test/helpers/no-network.ts [new]
  server/test/{eval-scoring,eval-rules,eval-content,eval-files}.test.ts [new], server/test/contracts.test.ts [edit]
reads (do not edit): the spec, server/INSIGHTS.md, client/INSIGHTS.md, reviewer-core/src/grounding.ts, server/src/vendor/shared/adapters.ts,
  server/src/modules/intent/input-hash.domain.ts, server/test/{grounding,seed-demo-pr}.test.ts, server/src/db/seed-demo-pr.ts, server/vitest.config.ts
provides:
  everything in "Data" and "Contracts"
  scoreTrial(expectations, kept) → { expectations, matches, passed }
  scoreRun(cases: EvalCaseSnapshot[], trials: number, results) → EvalScore
  contentKeyOf(content), datasetKeyOf(contentKeys); SCORING_VERSION = 1
consumes: —
skills: zod, postgresql-table-design, typescript-expert
steps:
  1. Write eval-scoring.test.ts from AC-37 to AC-44 and the Edge cases table and see it fail, then scoring.domain.ts. It imports only types. Kept findings are the grounded ones the engine returns.
  2. Move the parser (D11). newSideLines removes the "\ No newline" lines and the empty lines before "diff --git" and at the end, then uses the parser (P3). unreadable = a hunk without a new-side line that declares more than 0 of them, or a header number above 2^31 - 1.
  3. eval-rules.ts: size in UTF-8 bytes, NUL and lone surrogates in any text of the case, reversed lines before the range checks. The size is checked before anything is parsed. Never loop over a declared or an expected range; go through the lines of the diff. It takes the result of newSideLines, so it has type imports only (D12).
  4. Contracts, then the copy: cp -R server/src/vendor/shared/. client/src/vendor/shared/
  5. Schema in two steps (D1): remove the leaving columns, db:generate; add the new ones, db:generate. Neither run may ask a question. Do not migrate any database. db:generate needs no connection.
  6. verify:l06 = "vitest run --config vitest.l06.config.ts" with the setup file of D21. eval-files.test.ts compares eval-ci.ts and knowledge.ts of both copies and checks that specs/SPEC-11-eval-pipeline.md exists.
done when:
  U1.1 check-shared-sync.sh passes; EvalRun accepts null metrics; an expectation with an unknown key is refused; the changed contracts test passes.
  U1.2 0020 has only drops, 0021 only additions and the not-null of input_diff; an existing *.it.test.ts migrates an empty database with both.
  U1.3 Scoring: recall counts an expectation once; precision with unlabelled findings, with several findings on one range, and with a finding that touches both kinds; grounding with dropped citations; "no value" for each divisor of 0;
       another path or a neighbouring line does not match; reversed lines of a finding do (AC-37 to AC-40).
  U1.4 A trial and a case pass, fail or are incomplete as in AC-41 and AC-42, the empty list included; failed trials change no metric; the spread over rounds is right for 3 trials and null for 1; a round without a value is left out (AC-43).
  U1.5 The same input gives the same result twice; the file imports nothing at run time (AC-36).
  U1.6 Every reason of AC-14 has a test at its limit: 65,536 and 65,537 bytes with multi-byte text, 20 and 21 expectations, touching and separate ranges. src/api/public/webhooks.ts:88-91 is refused for the demo diff. "@@ -1 +1,999999999 @@" without content is refused at once, alone and next to a good hunk; an expectation with the lines 1 to 2,000,000,000 is checked at once.
  U1.7 Content key: same for another order of expectations, another name, notes or label; different for a changed diff, title, description, type, file or line. Dataset key: same for another order of cases (AC-28).
  U1.8 pnpm verify:l06 is green without Docker; a real request started in a test fails that test, also when the code under test catches the error.
  U1.9 grounding.test.ts passes unchanged; newSideLines gives the line numbers written in the test for a final line break, a "\ No newline" marker, two files with an empty line between them and a deletion-only hunk; each of these lines is also in buildLineIndex.
verify:
  srv typecheck; srv verify:l06; srv exec vitest run test/contracts.test.ts test/grounding.test.ts test/seed-demo-pr.test.ts test/adapters.test.ts
  itenv srv exec vitest run test/agents-versions.it.test.ts --reporter=verbose     # must run, not be skipped
  onion; bash scripts/check-shared-sync.sh; cli typecheck
  (cd mcp && "$NODE_BIN/npm" run typecheck); (cd agent-runner && "$NODE_BIN/npm" run typecheck)
```

```
U2 — Module evals: cases, launch, executor   agent: implementer-backend   wave: 1
depends_on: U1
covers: AC-3, AC-4, AC-6 to AC-9 (API), AC-14, AC-15, AC-18 to AC-24, AC-26 to AC-32, AC-34, AC-35, AC-44, AC-65 (save), AC-76, AC-77; LLM cost, Security
model: opus — concurrency, run lifecycle and paid model calls
owns (create/modify):
  server/src/modules/evals/routes.ts [edit], {cases.service,runs.service,run-executor,progress.domain,draft.domain}.ts [new]
  server/src/modules/evals/repository/{cases.repo,runs.repo,db-error}.ts [new]
  server/src/server.ts [edit: restart recovery only]
  server/src/modules/reviews/helpers.ts [edit: parameter type of taskLine only]
  server/test/{eval-executor,eval-progress,eval-draft}.test.ts [new], server/test/eval-lifecycle.it.test.ts [new]
reads (do not edit): the spec, everything U1 owns, server/src/modules/reviews/{run-executor,diff-loader}.ts, server/src/modules/reviews/repository/run.repo.ts, server/src/modules/agents/{service,helpers}.ts,
  reviewer-core/src/{prompt.ts,review/run.ts}, server/src/platform/{container,errors}.ts, server/src/adapters/mocks.ts, server/test/{run-executor-parallel.test.ts,multi-agent-launch.it.test.ts,helpers/pg.ts}
provides:
  the routes of "API" marked evals
  EvalRunsService.launch(workspaceId, agentId, { trials } | { caseId }) → { runId }, launchAll, cancel, makeCurrent, reapStaleRuns
consumes: scoreTrial, scoreRun, contentKeyOf, datasetKeyOf, checkEvalCase, newSideLines, parseUnifiedDiff; toPromptSkills (agents/helpers.ts:83); taskLine; AgentsService.update
skills: security, zod, postgresql-table-design
steps:
  1. draft.domain.ts: the diff of one file with its git headers from pr_files.patch, the expectation from the decision, agent null when it no longer exists (reviews.agent_id has no foreign key).
  2. Cases: check with checkEvalCase, then in one transaction lock the agent row, count (50), insert. A unique violation on finding_id → 409 with the existing case. PUT does not take agent_id or finding_id.
  3. Launch, through the queue of D5: one repeatable read transaction reads the agent, resolves container.llm for its provider (a callback of the service; ConfigError → rollback, no_api_key), then the linked skills in order, cases and dataset version, and inserts the run and one waiting row per trial. The executor gets this provider object. Nothing of the snapshot is read again afterwards.
  4. progress.domain.ts, pure: known cost, failures in a row by the order of ending, stop reason, final status and reason (AC-29 to AC-31).
     A run stopped by a limit waits for the trials that are already running.
  5. run-executor.ts: D8, D9. Each trial catches its own error and counts as failed. The engine gets a wrapped LLMProvider that adds up the cost of every answered call. cost_usd = that sum, null without any; cost_incomplete = a call failed or reported no cost. The sum counts for the $1 stop also when the trial fails; trials_without_cost counts the incomplete ones. NUL and lone surrogates are removed from findings, reasons and errors before saving.
     A database error of the run itself ends it with internal_error. Never log prompts, skills or diffs.
  6. Cancel and the end of a run are conditional updates (D7). reapStaleRuns: every running run → failed, server_restarted; server.ts awaits it before listen and logs an error. The first launch of the process awaits it again, before the transaction; if it fails there, the launch fails and the next one tries again.
  7. makeCurrent: AgentsService.update with provider, model, strategy and system_prompt from the snapshot.
  8. launchAll: enabled agents one after another; a refusal goes into skipped and does not stop the rest (P5).
done when:
  U2.1 Unit, messages captured by the mock model: equal to assemblePrompt with the prompt, skills, diff and description; the title is the first line inside the pr-description block; the instruction is taskLine with the values of D13;
       no other section; name, notes, labels and expectations appear nowhere (AC-22 to AC-24). The text of taskLine for a normal PR is unchanged.
  U2.2 Unit: two runs together never have more than 4 trials in the model, and the second one gets a turn before the first ends (AC-27).
  U2.3 Unit: case, agent and skill objects changed after the launch change neither the messages nor the score (AC-21).
  U2.4 Unit: $1 reached → no new trial, partial, cost_limit; reached with the last trial → done; 10 trials that all fail → at most 6 start, failures_in_a_row; a success between them resets; every status of AC-31; unknown costs are not counted; a paid first file followed by an error or by an unknown cost keeps its known cost (AC-29 to AC-31, AC-44).
  U2.5 Unit: after a cancel during the model call no trial starts and the late result is not saved; a cancel while a worker waits for the status read makes no call; a cancel between two files of one trial makes no further call (AC-32). Text with NUL and a cut emoji is saved without them.
  U2.6 Unit: drafts for an accepted and a dismissed finding, without an agent, without a patch (AC-3, AC-6, AC-7).
  U2.7 Integration with a model that waits: run, snapshot and waiting rows are in the database before the first call (AC-20); two launches at the same moment, 20 times: one run, one 409 (AC-26); while one launch is held in its provider check, a second one has read nothing (AC-28); a provider changed at that moment changes neither the saved nor the called one (AC-21);
       cancel keeps the finished trials (AC-32); reapStaleRuns, also by the first launch when it failed at the start (AC-31); deleting the agent removes the run, and no further call is made (AC-77).
  U2.8 The helper of D6 recognises 23505 in err.code and in err.cause.code.
verify:
  srv typecheck; srv verify:l06; srv exec vitest run test/run-executor-context.test.ts test/run-executor-parallel.test.ts test/reviews-helpers.test.ts
  itenv srv exec vitest run test/eval-lifecycle.it.test.ts --reporter=verbose     # must run, not be skipped
  onion
```

```
U3 — Module eval-views: dashboard, history, details, comparison   agent: implementer-backend   wave: 1
depends_on: U1
covers: AC-16, AC-17, AC-19 (what is left out), AC-25 (estimate), AC-43, AC-47 to AC-49, AC-51 to AC-54, AC-55 (exists), AC-56, AC-57, AC-59, AC-61 to AC-65 (data), AC-76; Performance
model: opus — new queries and the rules of comparing
owns (create/modify):
  server/src/modules/eval-views/routes.ts [edit], {service,repository,constants}.ts, {case-state,trend,compare,record}.domain.ts [new]
  server/src/modules/_shared/period.ts [new: PeriodQuery moved here], server/src/modules/agent-performance/routes.ts [edit: import it]
  server/test/eval-views-domain.test.ts [new], server/test/eval-views.it.test.ts [new]
reads (do not edit): the spec, everything U1 owns, server/src/modules/agent-performance/{service,repository,performance.domain,constants}.ts, server/src/modules/multi-agent/{service,repository}.ts, server/src/modules/ci/{routes,repository}.ts,
  server/src/modules/agents/helpers.ts, server/test/{agent-performance.it.test.ts,helpers/pg.ts}
provides: the GET routes of "API" marked eval-views
consumes: the tables, contracts and scoreTrial of U1; resolvePeriod (performance.domain.ts:76); toPromptSkills
skills: zod, postgresql-table-design, security
steps:
  1. Domain tests first. record.domain.ts: a run row plus the sums of its trial rows → EvalRunRecord; score is null unless done or partial.
  2. case-state.domain.ts: newest ended full or case run in which all trials of the case are done (P4); changed = another content key now; got as in P1.
  3. trend.domain.ts: delta of the newest done run against the newest earlier comparable one, looked up among all runs, not only in the period; alert from 2.0 points before rounding; break_before between neighbours.
  4. compare.domain.ts: older run left (ran_at, then id). Pair cases by content key: the same case_id first, then in list order. reasons empty = comparable. Skills by id; moved = another order among the common ones.
  5. repository.ts: one repeatable read, read-only transaction per answer. No query inside a loop. Lists never select config, cases or findings, only the values they need. Case runs appear only as `running` and in case results.
  6. Estimate: average known cost of a trial of the last done full run with the agent's present provider and model.
  7. dashboard: limit + 1 rows give has_more. "Show more" asks for a larger limit, as /ci-runs does.
done when:
  U3.1 Unit: delta outside the period, no comparable run → null, another dataset or scoring version → null (AC-52); 1.99 points no alert, 2.0 points alert, with the names of passed → failed cases and without a cause (AC-53).
  U3.2 Unit: null stays null in the trend; breaks for the dataset and for the scoring version (AC-57, AC-59).
  U3.3 Unit: states passed, failed, incomplete, never run; changed; edited back → not changed; heading count without changed ones (AC-16, AC-17).
  U3.4 Unit: comparison with each reason, delta null then; every skill change; only_skills_changed; two cases with the same content; not in both (AC-62 to AC-64); differs_from_agent and skills_differ_from_agent for each side, also when only one side differs (AC-65).
  U3.5 Integration: a full run, a partial, a cancelled and a case run give the right history, latest_done and newest; the case run is in no list (AC-19, AC-47, AC-48, AC-51); config_changed after a changed skill text (AC-56).
  U3.6 Integration: GET /eval/dashboard makes the same number of queries for 1 agent with 1 run and 5 agents with 30 runs, counted with a drizzle logger.
  U3.7 Integration: agent, case and run of another workspace → 404, also for one of two compared runs; two runs of different agents → 422 (AC-60, AC-76).
  U3.8 The tests of agent-performance pass unchanged.
verify:
  srv typecheck; srv verify:l06
  itenv srv exec vitest run test/eval-views.it.test.ts test/agent-performance.it.test.ts --reporter=verbose     # must run, not be skipped
  onion
```

```
U4 — Case form, finding button, menu item   agent: implementer-frontend   wave: 1
depends_on: U1
covers: AC-1, AC-2, AC-3, AC-5 to AC-8, AC-10 to AC-14, AC-19 (form), AC-46, AC-55 (form); Accessibility, AC-78
model: opus — two synchronised views of one state, opened from four places
owns (create/modify):
  client/src/lib/hooks/eval-cases.ts [new], client/src/components/eval-case/** [new, tests included]
  client/src/components/findings/FindingCard/{FindingCard.tsx,FindingCard.test.tsx,styles.ts} [edit]
  client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel/{FindingsPanel.tsx,FindingsPanel.test.tsx} [edit]
  client/src/app/repos/[repoId]/pulls/[number]/_components/ReviewRunAccordion/ReviewRunAccordion.test.tsx, client/src/app/repos/[repoId]/pulls/[number]/page.test.tsx [edit only if the new request breaks them]
  client/src/app/repos/[repoId]/multi-agent/[runId]/_components/{AgentTabs/AgentTabs.tsx,MultiAgentRunView/MultiAgentRunView.test.tsx} [edit]
  client/src/vendor/ui/{nav.ts,nav.test.tsx}, client/src/components/app-shell/active-key.test.ts [edit]
  client/messages/en/evalCase.json [new], client/messages/en/prReview.json [edit only if the button text belongs there]
reads (do not edit): the spec, client/INSIGHTS.md, client/src/vendor/shared/{eval-rules,diff-parser}.ts, client/src/vendor/ui/kit/{Drawer,Tabs,FormField,SelectInput,Textarea,TextInput}.tsx, client/src/components/confirm-dialog/ConfirmDialog.tsx,
  client/src/lib/hooks/{agents,multi-agent,reviews}.ts, client/messages/en/eval.json (old texts of caseEditor)
provides:
  EvalCaseDialog({ source, onClose }), source = { kind: "new", agentId } | { kind: "finding", findingId } | { kind: "case", caseId, add?: { file, start_line, end_line } }
  hooks useEvalCase, useEvalDraft, useFindingCases(prId), useSaveEvalCase, useDeleteEvalCase, useRunEvalCase
  every query key of evals starts with "evals"; every change invalidates ["evals"]
consumes: the contracts and rules of U1; the routes of U2 and `GET /eval-cases/:id`, `GET /eval-runs/:id` of U3
skills: zod
steps:
  1. Import EvalExpectation from "@devdigest/shared/contracts/knowledge", checkEvalCase from "@devdigest/shared/eval-rules", the parser from "@devdigest/shared/diff-parser", never from the barrel (D12).
  2. FindingCard gets an optional prop evalCase { caseId, onOpen }. The panel holds the open form and renders it once through a portal (D17). The disabled button has its reason as text with aria-describedby.
  3. FindingsPanel: its a / d / j / k keys must do nothing while a dialog is open; today they only ignore INPUT and TEXTAREA, so a key pressed on a select or button of the form would accept or dismiss the finding behind it.
  4. EvalCaseDialog: a Drawer in a portal. Closing with unsaved changes asks first. Agent select only for a new case.
  5. Rows and JSON: the last valid list is the state; a valid JSON text updates the rows, a change in a row rewrites the text. While the text is invalid, Save and Run case are disabled.
  6. Problems of checkEvalCase next to the field or row, by code; the same codes from a 422 answer are shown the same way.
  7. Run case: save, then run (P8), then read the run every 2 seconds until it ends. Show the expectations of the run's snapshot, not the rows of the form, with the returned findings, time and cost. All model text through the existing Markdown component or as plain text.
  8. nav.ts: "Eval Dashboard", key eval, /eval, last in SKILLS LAB, no shortcut key.
done when:
  U4.1 The button is on both pages; disabled with its reason without a decision; "In eval set" opens the case (AC-1, AC-2, AC-8).
  U4.2 Accepted → must_find, dismissed → must_not_flag, all fields filled, no POST before Save (AC-3, AC-4); the hint about lines, and for dismissed the second one (AC-5); no agent → Save disabled (AC-6); no diff → empty with a message (AC-7).
  U4.3 New: empty, agent set; saved: agent as text (AC-10). Diff, PR meta, notes, name and expected output are there (AC-11).
  U4.4 Row → JSON and JSON → row; both badges; the skeleton adds a row; the empty list shows its meaning (AC-12, AC-13).
  U4.5 Every problem of AC-14 is shown and sends nothing.
  U4.6 Run case: a failed save starts no run; a refused run leaves a saved case, and the next Save is a PUT; the result appears after polling (AC-19).
  U4.7 `add` puts a new must_find row, and nothing is sent (AC-55).
  U4.8 The menu item is under SKILLS LAB, equal to shell.json, active on /eval and /eval/a1 (AC-46).
  U4.9 With the form open, "a" and "d" on a button send no decision. The form opens, works and closes with the keyboard; focus returns to the opener.
verify:
  cli typecheck; cli exec vitest run eval-case FindingCard FindingsPanel ReviewRunAccordion multi-agent nav active-key "[number]/page"; cli test
```

```
U5 — Shared run parts: hooks, table, launch, details, comparison, chart   agent: implementer-frontend   wave: 1
depends_on: U1
covers: AC-22 and AC-35 (texts), AC-25, AC-33, AC-39, AC-43 to AC-45, AC-51, AC-53, AC-54, AC-55 (action), AC-57 to AC-65 (UI); Accessibility, AC-78
model: opus — a new chart and many run states used by three pages
owns (create/modify):
  client/src/lib/hooks/eval-runs.ts [new], client/src/components/eval-runs/** [new, tests included]
  client/src/lib/line-diff.ts, client/src/lib/line-diff.test.ts [new: moved]
  client/src/app/skills/_components/SkillEditor/_components/VersionDiffModal/{VersionDiffModal.tsx,helpers.ts,helpers.test.ts} [edit: lineDiff and diffStats leave]
  client/messages/en/evalRuns.json [new]
reads (do not edit): the spec, client/INSIGHTS.md, client/src/components/agent-metrics/** , client/src/lib/{format,period}.ts, client/src/lib/hooks/{multi-agent,agent-performance}.ts, client/src/vendor/ui/kit/{Drawer,Checkbox}.tsx,
  client/src/vendor/ui/charts/Sparkline.tsx, client/src/components/confirm-dialog/ConfirmDialog.tsx, client/src/app/agents/[id]/_components/AgentEditor/_components/StatsTab/_components/RunHistoryTable/RunHistoryTable.tsx
provides:
  hooks useEvalDashboard(limit), useAgentEvals(agentId, choice | null), useEvalRun(runId), useEvalComparison(a, b), useStartEvalRun, useStartAllEvalRuns, useCancelEvalRun, useMakeCurrent
  components EvalRunsPanel({ view, onAddExpectation }) = table with paging, selection, Compare, details and comparison; EvalRunTable({ runs, withAgent }); LaunchDialog({ targets, onStart }); RunProgress({ run, onCancel });
  MetricValue; MetricCards({ current, delta, trend }); RecallSparkline; TrendChart({ points }); RegressionBanner({ alert }); EvalNotes
  onAddExpectation(caseId, { file, start_line, end_line })
consumes: the contracts of U1; the routes of U2 and U3
skills: —
steps:
  1. Hooks: every key starts with "evals"; staleTime 0 and refetchOnMount "always"; 2 seconds while the view has a running run, else no interval; stop after a 404. Every change invalidates ["evals"]; make-current also ["agents"] and ["agent", id].
  2. MetricValue: one decimal, "—" for null, spread below, "incomplete" for partial. Label "Grounding pass rate" with its hint (AC-45); dropped citations next to it. Cost through CostValue.
  3. EvalRunTable: scrolls inside its frame, which has position: relative; long names are cut with the full text in title. Two checked runs enable Compare; only done and partial can be checked.
  4. LaunchDialog: radio 1, 3, 5 with 3 chosen; reviews and cost, "no estimate" without one; for several agents the totals and how many have no estimate.
  5. RunDetails in a Drawer: snapshot, per case and trial the words of AC-54, dropped citations with the reason, errors. "Add as expectation" only for unlabelled findings of a case that exists.
  6. RunComparison in a Drawer: warning first, no changes and no colours when reasons is not empty; lineDiff of the prompts; "changed cases only" off; "Make vN current" with a ConfirmDialog that names the skills if they differ.
  7. TrendChart: inline SVG, 0 to 100%, a gap for null, no line across a break, a mark and a text for it. Points are focusable; hover and focus open the same tooltip, Escape closes it. Lines differ in more than colour.
  8. RunProgress: "12 of 30", failed ones, Cancel; one polite live region announces only a change of status.
done when:
  U5.1 LaunchDialog: 3 at first, 10 cases × 3 = 30 reviews, the estimate, "no estimate" (AC-25).
  U5.2 On a fake clock: read again after 2 seconds, "12 of 30", no more reads after the end, Cancel sends the request (AC-33).
  U5.3 The table has every column of AC-51 for each status, the reason, "—" and "incomplete"; 20 rows, then 40.
  U5.4 Spread for 3 trials, none for 1; cost with "~" and the number of trials without a known cost (AC-43, AC-44); the label and hint of AC-45.
  U5.5 Details: found, missed, wrongly flagged, unlabelled, dropped with reason, error; "Add as expectation" calls back with file and lines and is absent for a deleted case (AC-54, AC-55). HTML in names and findings is text.
  U5.6 Chart: a gap for null, two separate line parts at a break with its text, all tooltip fields of AC-58, opened by Tab and by hover (AC-57 to AC-59).
  U5.7 Compare is disabled for 0, 1 and 3 runs and for a cancelled run; older left (AC-60); changes only for comparable runs (AC-61, AC-62); prompt lines, each skill change, "skills changed" (AC-63); filter off at first (AC-64).
  U5.8 "Make vN current" only where the run differs; nothing is sent before the confirmation; the skills note only for the side whose skills differ from the agent's (AC-65).
  U5.9 Banner with the metric, points, versions and case names, and no cause (AC-53). The tests of the Skills page pass.
verify:
  cli typecheck; cli exec vitest run eval-runs line-diff VersionDiffModal SkillEditor; cli test
```

```
U6 — Curated set and seed   agent: implementer-backend   wave: 2
depends_on: U1, and the candidate file of the preparation step
covers: AC-66, AC-67, AC-68; AC-69 (notes field)
model: opus — the labels decide whether the metrics mean anything
owns (create/modify): server/src/db/seed-eval-cases.ts [new], server/src/db/seed.ts [edit], server/test/eval-curated-set.test.ts [new], server/test/eval-seed.it.test.ts [new]
reads (do not edit): the spec, server/src/db/{seed-demo-pr,seed-prompts}.ts, server/INSIGHTS.md, $CANDIDATES (path given by the caller)
provides: EVAL_SEED_CASES: 10 cases with fixed ids
consumes: checkEvalCase, newSideLines, the table eval_cases
skills: security
steps:
  1. seed-eval-cases.ts has data and type imports only. seed.ts and it must not reach reviewer-core: the e2e job seeds before reviewer-core is installed.
  2. 10 cases as in AC-66. Take at least 3 from $CANDIDATES with the PR number in notes; keep diffs short and self-contained. Problems must fit what the General Reviewer prompt looks for: logic, async, null handling, contracts.
     Cases without must_find need code that looks suspicious and is right.
  3. A diff must not say in a comment what is wrong with it, and names must not give the answer away.
  4. seed.ts: after the agents, insert the missing ids for General Reviewer with onConflictDoNothing; stop at 50 cases. Never update.
done when:
  U6.1 Unit: exactly 10 different ids and names; at least 6 with must_find, at least 3 without, at least 3 with a source PR in notes; checkEvalCase finds no problem (AC-66).
  U6.2 Unit: no text matches the usual key patterns (sk-, sk_live_ + 24, ghp_, AKIA, AIza, PEM block); every fake key has DEMO_ONLY (AC-68).
  U6.3 Integration: seeding twice gives 10 cases; an edited one stays edited; a deleted one returns (AC-67).
  U6.4 The seed starts with reviewer-core/node_modules out of reach: grep shows no import path from seed.ts to @devdigest/reviewer-core.
verify:
  srv typecheck; srv verify:l06; srv exec vitest run test/seed-demo-pr.test.ts
  itenv srv exec vitest run test/eval-seed.it.test.ts --reporter=verbose; onion
```

```
U7 — /eval and /eval/:agentId   agent: implementer-frontend   wave: 2
depends_on: U3, U4, U5
covers: AC-22 and AC-35 (texts), AC-34 (UI), AC-47, AC-48, AC-49, AC-52, AC-53, AC-74, AC-75; Accessibility, AC-78
model: sonnet — composes the finished parts of U5
owns (create/modify): client/src/app/eval/** [new, tests included], client/messages/en/eval.json [edit: only the two pages; caseEditor, evalsTab and unused texts leave]
reads (do not edit): the spec, everything U4 and U5 provide, client/src/app/agent-performance/** , client/src/components/agent-metrics/{MetricsView,PeriodControl,StatCard}, client/src/lib/hooks/usePeriod.ts
provides: /eval, /eval/:agentId
consumes: useEvalDashboard, useAgentEvals, usePeriod, EvalRunsPanel, EvalRunTable, LaunchDialog, RunProgress, MetricCards, TrendChart, RegressionBanner, RecallSparkline, EvalNotes, EvalCaseDialog
skills: —
steps:
  1. Thin page.tsx files; AppShell with syncPulls={false}, as on Agent Performance.
  2. /eval: agent rows with a link to the agent's page, runs of all agents, "Show more" by a larger limit with the old rows kept. "Run all agents": totals, one confirmation, then started and skipped agents with reasons.
  3. /eval/:agentId: selector (keeps the period), link back, Run eval, period, cards, banner, chart, EvalRunsPanel. "Add as expectation" opens EvalCaseDialog.
  4. States by `data` first (MetricsView); no cases, no runs, none in the period; an unknown agent → "not found" with a link to /eval. No text in uppercase that the e2e flow waits for.
done when:
  U7.1 Rows with every value of AC-47, a newer failed run next to the done values, "—" without a done run; a running run is refreshed.
  U7.2 20 runs, then 40, without losing the first ones (AC-48).
  U7.3 "Run all agents": one confirmation with the totals, then started and skipped agents by name and reason (AC-34).
  U7.4 The agent page has every part of AC-49; the period is in the address and survives a reload; cards use only done runs (AC-52).
  U7.5 Loading without a digit, error with Retry, failed refresh keeps the data; the three empty states, with "Run eval" disabled without cases (AC-74, AC-75).
  U7.6 Both notes are shown: what is not sent to the model, and that the cost is not part of Agent Performance (AC-22, AC-35).
verify:
  cli typecheck; cli exec vitest run app/eval; cli test
```

```
U8 — Evals tab of the agent editor   agent: implementer-frontend   wave: 2
depends_on: U3, U4, U5
covers: AC-10 (entry), AC-16, AC-17 (UI), AC-18 (UI), AC-22 and AC-35 (texts), AC-50, AC-51, AC-56, AC-74, AC-75; Accessibility, AC-78
model: sonnet — composes the finished parts of U4 and U5
owns (create/modify):
  client/src/app/agents/[id]/_components/AgentEditor/_components/EvalsTab/** [new, tests included]
  client/src/app/agents/[id]/_components/AgentEditor/{AgentEditor.tsx,constants.ts,AgentEditor.test.tsx} [edit]
  client/src/app/agents/[id]/{page.tsx,page.test.tsx} [edit: VALID_TABS; no PR sync on this tab]
  client/messages/en/agents.json [edit: new block evals]
reads (do not edit): the spec, everything U4 and U5 provide, client/src/app/agents/[id]/_components/AgentEditor/_components/StatsTab/StatsTab.tsx, client/src/components/confirm-dialog/ConfirmDialog.tsx
provides: ?tab=evals
consumes: useAgentEvals(agentId, null), EvalCaseDialog, useRunEvalCase, useDeleteEvalCase, EvalRunsPanel, LaunchDialog, RunProgress, MetricValue, EvalNotes
skills: —
steps:
  1. Tab "Evals" between Context and Stats; the text editor.tabs.evals exists.
  2. Tiles of the latest done run, the mark of AC-56, link to /eval/:id, "Run all evals", "New eval case".
  3. Case list with the texts of AC-16, "changed since last run", actions as buttons with the case name in their label. Delete asks with ConfirmDialog. Run, and the launch, are disabled while a run is in progress.
  4. EvalRunsPanel for all runs. The same states as U7.
done when:
  U8.1 ?tab=evals opens the tab without a PR sync; tiles, link and all parts of AC-50 are there.
  U8.2 Rows for passed, failed, incomplete, never run, changed and "empty []"; the heading count (AC-16, AC-17).
  U8.3 Delete only after the confirmation (AC-18); edit opens the case; run starts a case run.
  U8.4 The mark of AC-56 follows config_changed.
  U8.5 The states of AC-74 and AC-75; a long name is cut with its full text available.
verify:
  cli typecheck; cli exec vitest run EvalsTab AgentEditor "agents/[id]/page"; cli test
```

```
U9 — e2e flow   agent: main   wave: 2 (after U6 and U7 are DONE)
depends_on: U4, U6, U7
covers: AC-46, AC-47, AC-75
model: — (main session)
owns (create/modify): e2e/specs/12-eval-dashboard.flow.json [new]
reads (do not edit): e2e/specs/09-agent-performance.flow.json, e2e/AGENTS.md, e2e/INSIGHTS.md
provides / consumes: the menu item of U4, the page of U7, the seed of U6
skills: —
steps: copy flow 09: root → /pulls → link "Eval Dashboard" → wait for /eval → wait for "General Reviewer" → wait for "No runs yet". No model call.
done when: U9.1 the flow and flows 01 to 11 pass. The new menu item and tab do not change a text the old flows wait for.
verify: CI only: workflow "e2e web". scripts/e2e.sh would share client/.next with the running dev web. Local check of the same behaviour: L1.
```

```
U10 — Integration tests of the eval API   agent: test-writer-backend   wave: 3
depends_on: U2, U3, U6 and their reviews
covers: AC-4, AC-8, AC-9, AC-14, AC-15, AC-17, AC-18, AC-19, AC-26, AC-28, AC-34, AC-35, AC-65, AC-71, AC-76, AC-77; Security (limit)
model: sonnet — tests on finished code
owns (create/modify): server/test/{eval-cases,eval-routes}.it.test.ts [new]
reads (do not edit): the spec, everything U2, U3 and U6 own, server/test/{multi-agent-launch.it.test.ts,workspace-scoping.it.test.ts,agent-performance.it.test.ts,helpers/pg.ts}
provides / consumes: —
skills: drizzle-orm-patterns, unit-testing (from SPEC-10)
steps: real app and database; mock model under the key `openrouter`; always MockSecretsProvider, so that no real key is read. Wait for a run by its status, never by time. "A run in progress" must be a launched one: the first launch reaps a `running` row made by hand.
done when:
  U10.1 Opening a draft writes nothing (AC-4); two saves of one finding at the same time: one case, one 409 (AC-8); accept, dismiss, delete of the finding leave the case (AC-9).
  U10.2 Each reason of AC-14 → 422 with its code; the 51st case → 409 naming 50 (AC-15); deleting a case keeps the run readable (AC-18).
  U10.3 No cases, no key, a case run in progress → 409 with the reason and no new row (AC-26); dataset versions 1, 1, 2, 1 for run, renamed case, edited case, edited back; a case run has none (AC-19, AC-28).
  U10.4 Run all: one started, the others skipped with reasons, disabled ones absent (AC-34). Counts of reviews, findings, agent_runs and the answer of /agents/performance do not change (AC-35).
  U10.5 make-current: new version with the four old values, old versions kept, skills unchanged (AC-65).
  U10.6 Every route with an id answers 404 for another workspace and changes nothing (AC-76). All tables and indexes of 0021 exist (AC-71).
  U10.7 With nodeEnv "production" and a silent log: ten refused launches over the launch routes, the eleventh is 429.
verify: itenv srv exec vitest run eval-cases.it eval-routes.it --reporter=verbose; srv typecheck
```

```
U11 — Flow tests of the eval pages   agent: test-writer-frontend   wave: 3
depends_on: U4, U5, U7, U8 and their reviews
covers: AC-8, AC-19, AC-33, AC-55, AC-60 to AC-65, AC-74; Accessibility
model: sonnet — tests on finished code
owns (create/modify): client/src/app/eval/eval-flow.test.tsx [new], client/src/app/agents/[id]/_components/AgentEditor/_components/EvalsTab/evals-tab-flow.test.tsx [new]
reads (do not edit): the spec, everything U4, U5, U7 and U8 own, client/src/app/repos/[repoId]/multi-agent/[runId]/_components/MultiAgentRunView/MultiAgentRunView.test.tsx
provides / consumes: —
skills: —
steps: only `fetch`, the address and the clock are fakes; hooks and components are real.
done when:
  U11.1 With the keyboard only: launch, progress, cancel, select two runs, compare, close; focus returns each time.
  U11.2 Details → "Add as expectation" → Save → the list is read again; nothing is sent before Save.
  U11.3 New case → Run case → result, without a reload; the list and the heading follow.
  U11.4 A run that ends while its drawer is open; a refresh that fails with 500 keeps the data, one with 404 shows "not found" and stops reading.
verify: cli exec vitest run eval-flow evals-tab-flow; cli typecheck
```

```
U12 — Documentation   agent: doc-writer   wave: 4
depends_on: PASS of plan-verifier
covers: — documentation of finished behaviour
model: sonnet — additions to existing pages
owns (create/modify): README.md, TESTING.md, server/README.md, client/README.md, e2e/README.md [edit]
reads (do not edit): the spec, this plan, the changed code
provides / consumes: —
skills: —
steps: feature bullet and the M6 row; routes, tables, run states, scoring and its known limits; the addresses; suites and `verify:l06` with what it checks; flow 12. Not AGENTS.md and nothing in .agents/: that would start the paid evals of SPEC-10.
done when: U12.1 every named route, file and command exists. U12.2 The limits of the spec's "Known limits" are linked, not copied.
verify: grep each named path and symbol
```

**Shell setup** (for every unit; it starts nothing)
```bash
ROOT=$(git rev-parse --show-toplevel); cd "$ROOT"
NODE_BIN="$HOME/.nvm/versions/node/v24.22.2/bin"
export PATH="$NODE_BIN:$PATH" pnpm_config_verify_deps_before_run=false
srv()   { (cd "$ROOT/server" && /opt/homebrew/bin/pnpm "$@"); }
cli()   { (cd "$ROOT/client" && /opt/homebrew/bin/pnpm "$@"); }
onion() { (cd "$ROOT" && "$NODE_BIN/node" .agents/skills/onion-architecture/scripts/check-onion.mjs); }
itenv() { ( export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock" TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock TESTCONTAINERS_RYUK_DISABLED=true; "$@" ); }
```
`srv typecheck` stops at the first error of its first half. If that is the known one in `simple-git.ts`, also run `srv exec tsc --noEmit -p tsconfig.test.json`.

### Execution order

| Wave | Units in parallel | Why this order |
|---|---|---|
| 0 | U1 `implementer-backend` | scoring, contract and schema come first |
| 1 | U2, U3 `implementer-backend` · U4, U5 `implementer-frontend` | all need only U1; no shared files. U4 and U5 meet only through the key prefix "evals" and the callback of U5 |
| 2 | U6 `implementer-backend` · U7, U8 `implementer-frontend`, then U9 `main` | pages on finished parts; the flow needs the seed and the page |
| — | reviews and fixes | see below |
| 3 | U10 `test-writer-backend` · U11 `test-writer-frontend` | tests on reviewed code |
| 4 | U12 `doc-writer` | only after `plan-verifier` says `PASS` |

**Before wave 0, main session**
1. New branch from `main` after the SPEC-10 PR. `git ls-files -v server/package.json` must start with `H`: TESTING.md says the file may be `skip-worktree`, and then the new script would not be committed.
2. Look who uses the dev stack on :3000/:3001. It runs from this checkout, so it restarts while files change: start no review there during the waves.
3. Candidates for U6: read accepted and dismissed findings of `ikachura/dev-digest` with their PR, lines and stored patch from `devdigest`, with `PGOPTIONS='-c default_transaction_read_only=on'`. Save them as JSON in the scratchpad. Only text that is public in that repository.

**After each wave:** typecheck of both packages, `srv verify:l06`, `cli test`, `onion`, sync check; after waves with UI the quick look of `run-plan`.

**After wave 2, dev database** (needs the go-ahead recorded for this night)
1. `select count(*)` of `eval_cases` and `eval_runs` must be 0; otherwise stop, because 0021 adds not-null columns. Dump `devdigest` to `my-learning/backups/`. Then `srv db:migrate`.
2. **AC-69 comes before the first seed.** Check every label of `seed-eval-cases.ts` against its diff, write the check into the case's notes, run `srv verify:l06`. Only then `srv db:seed`: the seed never changes an existing case, so a later correction would not arrive.

**Reviews start after wave 2** (U6 to U9): `architecture-reviewer` with `model: opus` (new modules, queries, model input) and the bug review → fixes → wave 3 → live check → sensitivity test → `plan-verifier` → U12. Ask the bug review to look at: launch and end transactions, stop conditions, late results, the form's two views, and the key handling behind an open form.

**Live check** (dev stack; paid runs of the default cheap model)

| # | Steps | Expected | AC |
|---|---|---|---|
| L1 | Menu → Eval Dashboard; both pages and the tab before any run | flow 12 by hand; "No runs yet" | 46, 47, 75 |
| L2 | Accept a finding of another agent than General Reviewer on a real PR, open the form, check the lines, save; dismiss another one; the same on the multi-agent page | filled forms, right types and hints, then "In eval set"; General Reviewer still has its 10 cases | 1 to 8 |
| L3 | Run eval with 1 trial; watch; open the details | "n of 10" grows without a reload; words and reasons of AC-54; note the cost per trial for the budget | 25, 33, 54 |
| L4 | Start again, Cancel in the middle, wait one minute | cancelled, finished trials kept, nothing added later | 32 |
| L5 | Ten launches with `curl` for an agent without cases, then one more | 409, then 429; nothing is paid | LLM cost |
| L6 | A second API on port 3211 with a copy of the database (`createdb devdigest_evals` + `pg_dump`), started with `DATABASE_URL=… API_PORT=3211 srv exec tsx src/server.ts`; launch, kill the process, start it again | "server restarted", finished trials kept. The dev stack is not touched. Drop the copy afterwards | 31 |
| L7 | A temporary agent with a model name that does not exist and two cases, 5 trials each; compare Agent Performance before and after all runs | failed with the reason "3 failures in a row" and the provider's error; at most 6 of 10 trials ended, the others never started; the numbers of Agent Performance are the same | 30, 31, 35 |
| L8 | Keyboard only; about 1000 px and wide; long names; light and dark | all actions work; tables scroll inside; `document.documentElement.scrollHeight === innerHeight` | Accessibility |

**Sensitivity test** (AC-72, AC-73; after L8, main session)
1. Read the OpenRouter balance. Estimate = cost per trial of L3 × 150. Do not start if this and the DevDigest reviews of the PR could pass $12. The stop of AC-29 limits the three runs to a little over $3.
2. While a run is in progress: no edits in `server/src` (tsx restarts the API) and no change of cases or skills.
3. Write the expectation into the ledger section first: (2) lower precision, (3) lower recall.
4. Check with a read-only query that General Reviewer has exactly the 10 ids of EVAL_SEED_CASES with the content of the file, and note them with the dataset version. A temporary case is deleted first. Then General Reviewer, 5 trials: baseline with its present prompt → prompt (2) saved in the editor → prompt (3) → compare each with the baseline. All three must show the same dataset version, model and skills. A `partial` run is repeated once.
5. "Make vN current" for the baseline; check that the prompt is the old one. Take the screenshot of the comparison.
6. If AC-73 is not reached, report the numbers as measured. Do not tune cases afterwards to reach it; the main session decides whether the labels are wrong or the criterion goes to `spec-creator`.

**The ledger and the user's own line.** `docs/retros/ledger.md` has an uncommitted line of the user (the L08 row). The new section goes to the end of the file, and only it is staged:
```bash
SECTION=<scratchpad>/l06-section.md; CLEAN=<scratchpad>/ledger-clean.md
git show HEAD:docs/retros/ledger.md > "$CLEAN"; cat "$SECTION" >> "$CLEAN"
cat "$SECTION" >> docs/retros/ledger.md
git update-index --cacheinfo 100644,"$(git hash-object -w "$CLEAN")",docs/retros/ledger.md
git diff --cached docs/retros/ledger.md   # only the new section
git diff docs/retros/ledger.md            # only the user's line
```
Stage every other file by name, never with `git add -A`. `.gitignore` and `simple-git.ts` stay uncommitted.

### Test plan
- **Server unit** (all in `verify:l06`): `eval-scoring`, `eval-rules`, `eval-content`, `eval-files`, `eval-executor`, `eval-progress`, `eval-draft`, `eval-views-domain`, `eval-curated-set` [new]. Changed: `contracts`.
- **Server integration:** `eval-lifecycle.it`, `eval-views.it`, `eval-seed.it`, `eval-cases.it`, `eval-routes.it` [new].
- **Client:** new tests in `components/eval-case`, `components/eval-runs`, `app/eval`, `EvalsTab`, `line-diff`; changed ones for `FindingCard`, `FindingsPanel`, `nav`, `active-key`, `AgentEditor`, the agent page, the multi-agent page and `VersionDiffModal`.
- **e2e:** flow 12 [new].
- **Final full check:** `srv typecheck`; `srv verify:l06`; `itenv srv test`; `onion`; `cli typecheck`; `cli test`; `bash scripts/check-shared-sync.sh`; typecheck and tests of `mcp/`, `reviewer-core/` and `agent-runner/`. CI only: `next build`, e2e.
- **Invariants:** no change in `reviewer-core/`, `agent-runner/`, `mcp/`, `.devdigest/`, `.agents/`, any `AGENTS.md`, `platform/` or `app.ts`.

### Cross-model review
Codex CLI 0.180.0, model `gpt-6.3-astra`, read-only, 2026-12-27. Verdict: "not ready", 12 findings, 4 blockers. The planner checked each one in the code: 9 accepted, 3 partly.

| # | Severity | Finding | Answer | Evidence and what changed |
|---|---|---|---|---|
| X1 | blocker | The provider is resolved before the snapshot and can differ from it | accepted | `container.llm` was called before the transaction, and an agent edit can come between. It is now called inside the transaction, for the agent just read. It only reads the key and builds a client, no network (`container.ts:176-226`). U2 step 3, U2.7 |
| X2 | blocker | The unique index does not protect the dataset version | accepted | A `repeatable read` launch that took its snapshot before an earlier commit, but inserts after that run has ended, sees old versions. Launches now go one after another through a queue of the process; one API process per database is already assumed (`app.ts:79`). The index stays as a second guard. D5, U2.7 |
| X3 | blocker | A tiny diff can declare a huge range | accepted | `grounding.ts:31-33` loops over the declared count when a hunk has no parsed new-side line. The engine does this too, so limiting only our own check is not enough: such a diff is refused before it is stored. No code of the feature loops over a declared or expected range. D11, U1 steps 2 and 3, U1.6. Needs a word in AC-14, see the decision of the main session |
| X4 | blocker | A last empty line and `\ No newline at end of file` count as lines | accepted | `diff-parser.ts:16,70-74`: both fall into the "context" branch. `newSideLines` now drops them before parsing. Ordinary reviews keep the old parser. Tests use fixed line numbers, not the grounding index. P3, U1 step 2, U1.6, U1.9 |
| X5 | should-fix | Races between the status read, cancel and delete | partly | Cancel: accepted. It marks the run in memory before the database update, and the engine checks that mark directly before each call (`run.ts:189`). Delete between two files of one trial: rejected. AC-77 forbids new trials, and this trial has already started; a signal from the agents module would be a new dependency for a few cents. D8, U2.5 |
| X6 | should-fix | Known costs are lost in a trial of several calls | accepted | `run.ts:209` turns the sum into null after one unknown cost, and an error returns nothing. The provider given to the engine is wrapped and adds up what each call reported. New column `cost_incomplete`. U2 step 5, U2.4 |
| X7 | should-fix | A failed recovery leaves `running` rows for good | accepted, with another fix | Stopping the API would also stop every other feature, for example before a migration is applied. Instead recovery runs again before the first launch of the process, when no run of its own can exist. A stale run can also be cancelled. D10, U2 step 6, U2.7 |
| X8 | should-fix | Another tab can edit the case between Save and Run | partly | True for two tabs of one local user within milliseconds. The run keeps its own copy, so the result is never wrong, only made from the newer text. The form now shows the expectations of the run's snapshot, not its own rows. A content key in the request is more than AC-19 asks for. U4 step 7 |
| X9 | should-fix | One "skills differ" value for two restore buttons | accepted | The two snapshots can have different skills. The value moves to each side. Contract, U3.4, U5.8 |
| X10 | should-fix | A swallowed network error leaves `verify:l06` green | accepted | The executor and the translation step (`run.ts:234`) catch errors. The guard records each attempt and fails the test in a global `afterEach`. D21, U1.8 |
| X11 | should-fix | Cases from L2 change the set of the sensitivity test | accepted | L2 uses findings of another agent. Before the test the ten ids and their content are checked. L2, sensitivity test step 4 |
| X12 | minor | L7 would pass without the stop rule | accepted | Two cases with 5 trials leave work in the queue: with 4 at once at most 6 trials can start. L7, U2.4 |

### Coverage

| AC | Units | How it is verified |
|---|---|---|
| AC-1 | U4 | U4.1; live check: L2 → the button is on both pages |
| AC-2 | U4 | U4.1 |
| AC-3 | U2, U4 | U2.6, U4.2; live check: L2 → the form is filled from the finding |
| AC-4 | U2, U4, U10 | U4.2, U10.1 |
| AC-5 | U4 | U4.2 |
| AC-6 | U2, U4 | U2.6, U4.2 |
| AC-7 | U2, U4 | U2.6, U4.2 |
| AC-8 | U2, U4, U10 | U4.1, U10.1 |
| AC-9 | U2, U10 | U10.1 |
| AC-10 | U4, U8 | U4.3 |
| AC-11 | U4 | U4.3 |
| AC-12 | U4 | U4.4 |
| AC-13 | U4 | U4.4 |
| AC-14 | U1, U2, U4, U10 | U1.6, U4.5, U10.2 |
| AC-15 | U2, U10 | U10.2 |
| AC-16 | U3, U8 | U3.3, U8.2 |
| AC-17 | U3, U8 | U3.3, U3.5, U8.2 |
| AC-18 | U2, U8, U10 | U8.3, U10.2 |
| AC-19 | U2, U3, U4, U10, U11 | U3.5, U4.6, U10.3, U11.3 |
| AC-20 | U2 | U2.7 |
| AC-21 | U2 | U2.3 |
| AC-22 | U2, U5, U7, U8 | U2.1, U7.6 |
| AC-23 | U2 | U2.1 |
| AC-24 | U2 | U2.1 |
| AC-25 | U3, U5 | U5.1; live check: L3 → number of reviews and estimate |
| AC-26 | U2, U10 | U2.7, U10.3 |
| AC-27 | U2 | U2.2 |
| AC-28 | U1, U2, U10 | U1.7, U10.3 |
| AC-29 | U2 | U2.4 |
| AC-30 | U2 | U2.4; live check: L7 → stopped with trials left over |
| AC-31 | U2 | U2.4, U2.7; live check: L6 → "server restarted" |
| AC-32 | U2 | U2.5, U2.7; live check: L4 → cancelled, nothing added later |
| AC-33 | U5, U11 | U5.2, U11.1; live check: L3 → progress grows |
| AC-34 | U2, U7, U10 | U7.3, U10.4 |
| AC-35 | U2, U7, U10 | U7.6, U10.4; live check: L7 → same Agent Performance |
| AC-36 | U1 | U1.5 |
| AC-37 | U1 | U1.3 |
| AC-38 | U1 | U1.3 |
| AC-39 | U1, U5 | U1.3, U5.3 |
| AC-40 | U1 | U1.3, U1.4 |
| AC-41 | U1 | U1.4 |
| AC-42 | U1 | U1.4 |
| AC-43 | U1, U5 | U1.4, U5.4 |
| AC-44 | U2, U3, U5 | U2.4, U5.4 |
| AC-45 | U5 | U5.4 |
| AC-46 | U4, U9 | U4.8; CI only: flow 12; live check: L1 → menu item opens /eval |
| AC-47 | U3, U7, U9 | U3.5, U7.1 |
| AC-48 | U3, U7 | U3.5, U7.2 |
| AC-49 | U3, U7 | U7.4 |
| AC-50 | U8 | U8.1 |
| AC-51 | U3, U5, U7, U8 | U3.5, U5.3 |
| AC-52 | U3, U7 | U3.1, U7.4 |
| AC-53 | U3, U5 | U3.1, U5.9 |
| AC-54 | U3, U5 | U5.5; live check: L3 → words, reasons, time and cost |
| AC-55 | U3, U4, U5, U11 | U4.7, U5.5, U11.2 |
| AC-56 | U3, U8 | U3.5, U8.4 |
| AC-57 | U3, U5 | U3.2, U5.6 |
| AC-58 | U5 | U5.6 |
| AC-59 | U3, U5 | U3.2, U5.6 |
| AC-60 | U3, U5, U11 | U3.7, U5.7, U11.1 |
| AC-61 | U3, U5 | U5.7; live check: sensitivity test, step 4 → both runs with changes |
| AC-62 | U3, U5 | U3.4, U5.7 |
| AC-63 | U3, U5 | U3.4, U5.7 |
| AC-64 | U3, U5 | U3.4, U5.7 |
| AC-65 | U2, U3, U5, U10 | U3.4, U5.8, U10.5 |
| AC-66 | U6 | U6.1 |
| AC-67 | U6 | U6.3 |
| AC-68 | U6 | U6.2 |
| AC-69 | U6, main session | live check: "After wave 2", step 2 → a recorded check in the notes of all 10 cases |
| AC-70 | U1, U2, U3, U6 | U1.8, and `pnpm verify:l06` green with all files of the test plan |
| AC-71 | U1, U10 | U1.2, U10.6 |
| AC-72 | main session | live check: sensitivity test, steps 3 and 4 → three runs in the ledger, expectation written first |
| AC-73 | main session | live check: sensitivity test, steps 4 and 5 → recall and spread, baseline prompt current again |
| AC-74 | U7, U8, U11 | U7.5, U8.5, U11.4 |
| AC-75 | U7, U8, U9 | U7.5, U8.5; live check: L1 |
| AC-76 | U2, U3, U10 | U3.7, U10.6 |
| AC-77 | U2, U10 | U2.7 |
| AC-78 | U4, U5, U7, U8 | tests render with the real message files; `architecture-reviewer` checks for fixed texts |

Non-functional: LLM cost → U2.4, U10.7, L5. Performance → U3.6. Security → U2 step 5, U5.5, U10.6. Accessibility → U4.9, U5.6, U11.1, L8. Compatibility → U1.1, U1.9, U2.1.

### Risks & mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| The API restarts during a paid run, because tsx watches this checkout | the run fails, money is lost | rule in the sensitivity test; finished trials stay visible |
| Unit tests or the push hook open the dev database | live runs would be reaped | D10: recovery only in `server.ts` |
| drizzle-kit asks a question and hangs | U1 blocked | D1: drops and additions in separate runs |
| Different drizzle versions here and in CI | the race of two launches gives 500 in CI only | D6 with a test for both shapes |
| A wrong label in the curated set | the metrics measure the label, not the agent | AC-69 before the first seed; two kinds of reviews of U6 |
| The cheap model misses most `must_find`, so the baseline recall is too low for 20 points | AC-73 fails | L3 shows the level early, before 150 reviews are paid |
| Four model calls hang | all eval runs wait | D23: a limit of 3 minutes per call and one more attempt; Cancel frees the place. The provider's own timeout was not enough, see L3 |
| U4 and U5 change side by side and do not fit | rework in wave 2 | fixed props, key prefix and callback in both units; typecheck after the wave |
| Snapshots with 50 large cases | up to about 3 MB per run | lists never select them (U3 step 5) |
| Secret scanning reacts to a fake key | push blocked | U6.2 |

### Open questions
- Does the provider report a cost for every call? If many trials have none, the stop of AC-29 is weaker. The main session checks "trials without a known cost" in L3 before the sensitivity test.
- Is `agent-browser` installed here? If yes and the dev web is stopped by its owner, `scripts/e2e.sh` can run locally; otherwise CI decides.
- The spec allows a new case for a finding whose stored diff is newer than the review. If L2 often shows wrong lines, the main session notes it for a later spec; it is not solved here.

### Sources read
- **From the caller, not measured again:** order after SPEC-10, green test counts, budget, uncommitted files.
- **Rules:** `AGENTS.md`, `AGENTS.local.md`, `AGENTS.md` of `server`, `client`, `reviewer-core`, `e2e`; `INSIGHTS.md` of `server`, `client`, `e2e`; `TESTING.md`; `.agents/skills/run-plan/SKILL.md`, `.agents/skills/pr-self-review/routing.json`, `check-onion.mjs`; `.agents/agents/{implementer-backend,test-writer-backend}.md`; skills onion-architecture and frontend-architecture.
- **Specs:** SPEC-11; SPEC-08 plan; SPEC-10 and SPEC-06 by search; `my-learning/hw-06/{task,decisions}.md`; `docs/retros/ledger.md` by search.
- **Server:** `app.ts`, `server.ts`, `platform/{container,errors}.ts`, `platform/config.ts` by search, `modules/index.ts`, `modules/_shared/schemas.ts`, `modules/reviews/{run-executor,service,routes,helpers,constants,diff-loader}.ts`, `modules/reviews/repository/{run,review}.repo.ts`, `modules/agents/{service,repository,helpers,routes}.ts`, `modules/agent-performance/{routes,service,repository,performance.domain}.ts`, `modules/multi-agent/repository.ts`, `modules/ci/{routes,repository,runs.service}.ts`, `db/{schema,rows,client,seed,seed-demo-pr}.ts`, `db/seed-prompts.ts` in part, `db/schema/{eval,agents,reviews,pulls}.ts`, migration 0000 by search, `adapters/{mocks,git/diff-parser}.ts`, `vendor/shared/index.ts`, `vendor/shared/contracts/{knowledge,eval-ci,findings}.ts`, `observability.ts` and `adapters.ts` by search, `package.json`, `vitest.config.ts`, `drizzle.config.ts`, `tsconfig.json`; installed versions of drizzle-orm and drizzle-kit; `@fastify/rate-limit` by search.
- **Server tests:** `helpers/pg.ts`, `routes-smoke`, `seed-demo-pr`; in part `contracts`, `run-executor-parallel`, `multi-agent-launch.it`.
- **reviewer-core:** `src/{prompt,grounding}.ts`, `src/review/run.ts`, `output-guard.ts` by search.
- **Client:** `vendor/ui/{nav.ts,nav.test.tsx}`, `vendor/ui/charts/{LineChart,Sparkline,MetricCard}.tsx`, `vendor/ui/kit/{Drawer,Modal}.tsx`, `components/app-shell/{AppShell.tsx,helpers.ts,active-key.test.ts}`, `components/confirm-dialog/ConfirmDialog.tsx`, `components/findings/FindingCard/FindingCard.tsx` (styles by search), `components/agent-metrics/{index.ts,PeriodControl,MetricsView,CostValue,RunStatusLabel}`, `lib/{api,format,period}.ts`, `lib/hooks/{agents,agent-performance,multi-agent,usePeriod}.ts`, `reviews.ts` by search, the agent page with `AgentEditor`, its constants and test, `StatsTab`, `RunHistoryTable`, `useDialogKeyboard.ts`, `AgentPerformanceView`, `FindingsPanel` and `AgentTabs`, the tests of `FindingsPanel`, `ReviewRunAccordion` and `MultiAgentRunView` in part, `VersionDiffModal` with its helpers, `messages/en/{eval,agents,shell}.json`, `next.config.mjs`, `i18n/request.ts` by search.
- **e2e, scripts, CI:** flows 03 and 09, `scripts/{e2e,check-shared-sync}.sh`, workflows by search.
- **Web:** none. No command was run: this plan is made by reading only.
