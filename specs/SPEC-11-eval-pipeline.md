# Spec: Eval Pipeline for reviewer agents | Spec ID: SPEC-11 | Status: implemented
Supersedes: [SPEC-08](SPEC-08-multi-agent-review.md), Non-goals: only "Turn into eval case" and the menu item "Eval Dashboard". "Learn" and "Reply to author" stay out.

## Problem and why
A user changes the prompt, model or skills of a reviewer agent and cannot tell whether the agent became better or worse: one review of one PR shows only an impression. DevDigest already saves which findings the user accepted or dismissed, but does not use these decisions.

This spec turns them into eval cases, runs an agent on a fixed set of cases, measures the result in code, and compares two runs honestly.

## Goals / Non-goals

**Goals**
- Eval cases made from accepted and dismissed findings, and by hand (Case Editor).
- A run that keeps its own copy of the cases and of the agent's configuration.
- Recall, precision and grounding pass rate calculated without a model, with exact formulas.
- History, comparison of two runs, a trend chart, and a way back to an earlier configuration.
- Known limits of cost, and a visible difference between "worse" and "not comparable".
- A curated set of cases, a sensitivity test and `pnpm verify:l06`.

**Non-goals**
- Evals of the development harness, of own skills and the push hook (SPEC-10); skill-owned cases in the product.
- An LLM judge; a score that joins the metrics; evals of the product in CI; import and export of cases.
- "Learn" and "Reply to author" on the finding card.
- The "Files" input tab: the engine takes no files. The "Run on save" toggle: "Run case" saves first.
- Measuring repository context: see AC-22.
- Deleting single runs; a copy of cases to another agent.
- Any change of `INJECTION_GUARD`, of the untrusted wrapping or of the prompt of ordinary reviews.

## Terms
- **Case** — one diff with an optional PR title and description, and 0 to 20 expectations. It belongs to one agent.
- **Expectation** — `must_find` or `must_not_flag`, a file and a first and last line of the new side of the diff. Severity, category and title are optional labels and are not scored.
- **Content of a case** — the diff, PR title, PR description, and the type, file and lines of its expectations. The name, notes and optional labels are not part of it.
- **Trial** — one review of one case. A **finished** trial returned a review; a **failed** one ended with an error.
- **Full run** — one launch of one agent on all its cases. **Case run** — "Run case" on one case. "Run" without a word before it means a full run.
- **Kept finding** — a finding that passed the grounding gate. **Dropped citation** — one that did not.
- **Touch** — a kept finding touches an expectation when the file path is the same, character by character, and the line ranges share at least one line.
- **Unlabelled finding** — a kept finding that touches no expectation.
- **Configuration** — provider, model, strategy, system prompt, and the sent skills in their order with name and text.
- **Prompt version** — the version of the agent, which grows with each saved prompt.
- **Dataset version** — a number per agent for one exact content of its case set (AC-28).
- **Comparable runs** — two `done` runs of one agent with the same dataset version and the same scoring version.

## User stories
- **US-1**: As a user, I want to turn a decision on a finding into a case, so that real mistakes protect the agent.
- **US-2**: As a user, I want to write, view and edit cases by hand, so that the set also has problems the agent has never seen.
- **US-3**: As a user, I want to run an agent on a fixed set within known limits, so that I get repeatable numbers at a known price.
- **US-4**: As a user, I want metrics with exact rules, so that I know what a number means.
- **US-5**: As a user, I want to compare two runs and see trends, so that I can keep a change or go back.
- **US-6**: As the author of the homework, I want a curated set, a check without a model and a sensitivity test, so that I can prove that the pipeline works.

## Acceptance criteria (EARS)
The check type is in brackets: `unit` (no database, no model), `integration` (database), `live` (live check on the running app).

### Case from a finding
- **AC-1** (US-1) [unit]: An expanded finding card on the PR page and in the Tabs view of the multi-agent results SHALL have the button "Turn into eval case".
- **AC-2** (US-1) [unit]: WHILE the finding is neither accepted nor dismissed, the button SHALL be disabled and say that a decision is needed first.
- **AC-3** (US-1) [unit, live]: WHEN the user clicks the button, the system SHALL open the case form filled with the stored diff of the finding's file, the PR title and description, the finding's agent, and one expectation with the finding's file, lines, severity, category and title: `must_find` for an accepted finding, `must_not_flag` for a dismissed one.
- **AC-4** (US-1) [integration]: The system SHALL store nothing before the user saves the form.
- **AC-5** (US-1) [unit]: The form opened from a finding SHALL ask the user to check the lines, because the stored diff can be newer than the review; for a dismissed finding it SHALL also say that a dismissal does not prove that there is no problem.
- **AC-6** (US-1) [unit]: WHERE the finding has no existing agent, the form SHALL have no agent chosen, and saving SHALL stay disabled until the user chooses one.
- **AC-7** (US-1) [unit]: IF the finding's file has no stored diff, THEN the form SHALL open with an empty diff and say so.
- **AC-8** (US-1) [integration]: A finding SHALL have at most one case. WHILE it has one, the button SHALL be "In eval set" and open that case.
- **AC-9** (US-1) [integration]: A later decision on the finding, or its deletion, SHALL not change or delete the case.

### Case Editor
- **AC-10** (US-2) [unit]: "New eval case" SHALL open the same form empty, with the agent of the page already set. The agent of a saved case SHALL not be changeable.
- **AC-11** (US-2) [unit]: The form SHALL have the name, the input tabs Diff and PR meta (title, description), notes, and the expected output.
- **AC-12** (US-2) [unit]: The expected output SHALL be shown as rows (type, file, first line, last line and the optional labels) and as JSON of the same data. A valid change in one view SHALL appear in the other. The form SHALL show "valid JSON" or "invalid JSON", and "Finding skeleton" SHALL add an empty expectation.
- **AC-13** (US-2) [unit]: An empty list of expectations SHALL be allowed and shown as "empty []", with the meaning "any finding is wrong".
- **AC-14** (US-2) [unit, integration]: IF the name is empty, the diff is over 64 KB, has a NUL character, has no file with a hunk, has a hunk that declares new-side lines but contains none, or has a number above 2^31 - 1 in a hunk header, the JSON is invalid, there are more than 20 expectations, a first line is after its last line, an expectation shares no line with the new side of its file in the diff, or a `must_find` and a `must_not_flag` range of the case share a line, THEN the system SHALL not save and SHALL show the reason. The API SHALL refuse the same input.
- **AC-15** (US-2) [integration]: IF the agent already has 50 cases, THEN the system SHALL refuse a new one and name the limit.
- **AC-16** (US-2) [unit]: The Evals tab SHALL list the agent's cases with name, "expected N findings, got M", severity and category or "empty []", the state (passed, failed, incomplete, never run), and the actions run, edit and delete. The heading SHALL show how many cases passed in their last result, out of all cases.
- **AC-17** (US-2) [unit, integration]: The last result of a case SHALL come from the newest full or case run in which all its trials finished; IF it was run but never finished in this way, THEN its state SHALL be "incomplete". IF the content of the case was changed after that result, THEN the result SHALL be marked "changed since last run" and not counted as passed.
- **AC-18** (US-2) [integration]: WHEN the user confirms the deletion of a case, the system SHALL delete it; the runs that used it SHALL stay readable.
- **AC-19** (US-2) [integration]: "Run case" SHALL save the form and, only if that succeeds, start a case run with 1 trial. The form SHALL show its result, expected and returned findings, time and cost. A case run SHALL not appear in the history, metric cards, trend or comparison and SHALL not create a dataset version.

### Run
- **AC-20** (US-3) [integration]: `POST /agents/:id/eval-runs` SHALL save the run and its snapshot, all read at one moment, before the first model call: the content, name and labels of every case, the configuration, the prompt version, the dataset version, the number of trials and the scoring version.
- **AC-21** (US-3) [unit]: A change or deletion of a case, the agent or a skill after the launch SHALL not change what the run sends or how it is scored; the later views SHALL show the saved snapshot.
- **AC-22** (US-3) [unit]: Each trial SHALL use the same `reviewPullRequest` engine, grounding gate and instruction text as an ordinary review, with the configuration and the case from the snapshot. PR intent, linked specs, attached documents, callers, the repo map and the rank note SHALL not be sent. The eval pages SHALL say so.
- **AC-23** (US-3) [unit]: The name, notes, expectations and labels of a case SHALL never be sent to the model.
- **AC-24** (US-3) [unit]: The diff, PR title and PR description of a case SHALL reach the model only inside the engine's existing untrusted blocks; the title SHALL be sent as the first line of the PR description block, and the instruction text SHALL have fixed neutral values in place of the PR number, title and author.
- **AC-25** (US-3) [unit]: Before a full run the user SHALL choose 1, 3 or 5 trials per case, with 3 chosen at first, and SHALL see the number of reviews and the estimated cost: the average known cost of a trial in the agent's last `done` run with the same provider and model, times the number of reviews, or "no estimate".
- **AC-26** (US-3) [integration]: IF the agent has no cases, has a full or case run in progress, or its provider has no API key, THEN the system SHALL refuse the launch with the reason and save no run.
- **AC-27** (US-3) [unit]: At most 4 trials SHALL run at the same time in all eval runs together.
- **AC-28** (US-3) [unit, integration]: WHEN a full run starts, its dataset version SHALL be the number already used by this agent for a set with the same contents, in any order, or else the agent's highest number plus 1, starting with 1.
- **AC-29** (US-3) [unit]: WHILE trials are left and the sum of the known costs of the run has reached $1, the system SHALL start no new trial and end the run as `partial` with this reason.
- **AC-30** (US-3) [unit]: WHEN 3 trials that ended one after another have failed, the system SHALL start no new trial and end the run with this reason.
- **AC-31** (US-3) [unit, integration]: A run SHALL end as `done` when all trials finished; as `partial` when at least one finished and at least one did not; as `failed` when none finished; as `cancelled` when the user stopped it. After a server restart, a run that was in progress SHALL be `failed` with the reason "server restarted", and its finished trials SHALL stay in the details.
- **AC-32** (US-3) [integration, live]: WHEN the user clicks Cancel, the system SHALL end the run as `cancelled`, start no new trial, keep the finished trials and ignore results that arrive later.
- **AC-33** (US-3) [unit, live]: WHILE a run is in progress, the page SHALL read it every 2 seconds and show its finished and total trials, for example "12 of 30".
- **AC-34** (US-3) [integration]: "Run all agents" SHALL, after one confirmation with the totals of AC-25, start one run for each enabled agent that has cases. Agents that AC-26 refuses SHALL be skipped and named with the reason; the others SHALL start.
- **AC-35** (US-3) [integration]: Evals SHALL create no reviews, findings or `agent_runs`, so that Agent Performance does not change; the eval pages SHALL say that their cost is not included there.

### Scoring
- **AC-36** (US-4) [unit]: Scoring SHALL be done by code only, with no model call and no database access, and the same input SHALL always give the same result.
- **AC-37** (US-4) [unit]: **Recall** SHALL be the number of `must_find` expectations touched by at least one kept finding, divided by all `must_find` expectations. Several findings that touch one expectation SHALL count once.
- **AC-38** (US-4) [unit]: **Precision** SHALL be the number of kept findings that touch a `must_find` and no `must_not_flag` expectation, divided by all kept findings. Unlabelled findings therefore lower it. Several findings on one `must_find` range SHALL each count as correct.
- **AC-39** (US-4) [unit]: **Grounding pass rate** SHALL be kept findings divided by kept findings plus dropped citations. The number of dropped citations SHALL be shown next to it. Dropped citations SHALL not count in recall or precision.
- **AC-40** (US-4) [unit]: Each metric of a run SHALL be calculated from sums over all its finished trials, not from averages of cases or trials. IF the divisor is 0, THEN the metric SHALL be "—", never 0% or 100%.
- **AC-41** (US-4) [unit]: A trial SHALL pass when every `must_find` expectation is touched and no `must_not_flag` expectation is; with an empty list, when there is no kept finding. An unlabelled finding or a dropped citation SHALL not fail a case that has expectations.
- **AC-42** (US-4) [unit]: A case SHALL pass in a run only when all its trials passed, and SHALL show the count, for example "2/3". A case with a failed or not started trial SHALL be "incomplete": neither passed nor failed. Failed trials SHALL not count in any metric.
- **AC-43** (US-4) [unit]: WHERE a run has more than 1 trial per case, each metric SHALL be shown with its lowest and highest value over the trial rounds, where round n is trial n of all cases.
- **AC-44** (US-4) [unit]: The cost of a run SHALL be the sum of the known costs of its trials, with the number of trials without a known cost next to it, and in the format of SPEC-06 AC-13 (`~` for estimates).
- **AC-45** (US-4) [unit]: The metric SHALL be named "Grounding pass rate" in the UI, with a hint that a valid citation does not prove that the finding is right.

### History and details
- **AC-46** (US-5) [unit]: The sidebar section SKILLS LAB SHALL have the item "Eval Dashboard", which opens `/eval` and is marked as active on all eval pages.
- **AC-47** (US-5) [unit]: `/eval` SHALL show a row for every agent of the workspace with name, model, prompt version, time, passed cases, the three metrics and a recall sparkline of its `done` runs. The values SHALL come from the latest `done` run; IF a newer run has another status, THEN that status SHALL be shown too. An agent without a `done` run SHALL show "—" for the values.
- **AC-48** (US-5) [unit]: `/eval` SHALL also list the runs of all agents, newest first, with agent, time, status, prompt version, metrics and passed cases: 20 at first and 20 more on each "Show more".
- **AC-49** (US-5) [unit]: The page of one agent under `/eval` SHALL have an agent selector, a link back to all agents, "Run eval", the period control with the rules of SPEC-06 AC-3 to AC-5, three metric cards with value, delta and sparkline, the trend chart and the runs of the period.
- **AC-50** (US-5) [unit]: The agent editor SHALL have a tab Evals, opened by `?tab=evals`, with the tiles Recall, Precision, Grounding pass rate and Cases passed of the latest `done` run, the cases (AC-16), "Run all evals", the history, the comparison and a link to the agent's page of the dashboard.
- **AC-51** (US-5) [unit]: Both histories of one agent SHALL show for every run: time, status, model, prompt version, dataset version, trials, metrics, number of dropped citations, passed cases and cost, newest first, 20 at a time. A `partial` run SHALL show its numbers marked "incomplete"; a `failed` or `cancelled` one SHALL show "—" for metrics and passed cases; all three SHALL show the reason.
- **AC-52** (US-5) [unit]: Metric cards, tiles, sparklines, trend, deltas and the banner SHALL use only `done` runs. The delta of a run SHALL be made against the newest earlier comparable run, also when that one is outside the period; IF there is none, THEN it SHALL be "—".
- **AC-53** (US-5) [unit]: WHERE a metric of the latest `done` run in the period is at least 2 percentage points lower than in its earlier comparable run, compared before rounding, the agent's page SHALL show a banner with the metric, the points, both prompt versions and the names of the cases that passed before and failed now. It SHALL name no cause.
- **AC-54** (US-5) [unit, live]: WHEN the user opens a run, the system SHALL show its snapshot and, for each case and trial, the expectations with "found", "missed" or "wrongly flagged", the unlabelled findings, the dropped citations with their reason, and the error, time and cost.
- **AC-55** (US-5) [unit]: An unlabelled finding in the details SHALL have "Add as expectation", which opens the form of the current case with a new `must_find` row of that file and lines; nothing SHALL be stored before Save. IF the case was deleted, THEN the action SHALL not be offered.
- **AC-56** (US-5) [unit, integration]: IF the agent's present configuration differs from that of its latest `done` run, THEN the Evals tab SHALL show the mark "configuration changed since the last run".

### Trend chart
- **AC-57** (US-5) [unit]: The trend chart SHALL show recall, precision and grounding pass rate of each `done` run in the period, oldest first, on a scale from 0 to 100%. A metric without a value SHALL be a gap, not 0.
- **AC-58** (US-5) [unit]: The tooltip of a point SHALL show the metric values, model, prompt version, dataset version, cost and number of trials. It SHALL also open with the keyboard.
- **AC-59** (US-5) [unit]: WHERE two neighbouring runs have a different dataset version or scoring version, the lines SHALL break between them, with a visible mark and a text that the points before and after it cannot be compared.

### Comparison
- **AC-60** (US-5) [unit]: The user SHALL be able to select two runs of one agent with the status `done` or `partial` and open "Compare", which is disabled unless exactly two are selected. The older run SHALL always be on the left.
- **AC-61** (US-5) [unit, live]: The comparison SHALL show for both runs recall, precision, grounding pass rate, passed cases, cost, model, prompt version, dataset version and trials, and, for comparable runs, the change of each metric and of the cost.
- **AC-62** (US-5) [unit]: IF the two runs are not comparable, THEN the comparison SHALL show a warning with the reason, for example "Different case sets (v3 → v4)", different scoring rules or an incomplete run, and both values, but no changes and no colours for better or worse.
- **AC-63** (US-5) [unit]: The comparison SHALL show the differences of the configurations: provider, model, strategy, the system prompt line by line, and skills added, removed, moved or with another text. WHERE the prompt versions are equal and the skills differ, it SHALL say "skills changed".
- **AC-64** (US-5) [unit]: The comparison SHALL list every case with its result in both runs and mark those that changed between passed and failed. A case whose content is not the same in both runs SHALL be marked "not in both". The filter "changed cases only" SHALL be off at first.
- **AC-65** (US-5) [unit, integration]: The comparison SHALL offer "Make vN current" for each of the two runs whose provider, model, strategy or system prompt differs from the agent's present one. WHEN the user confirms, the system SHALL save these four values as a new version of the agent and keep all old versions. It SHALL not change skills, and the dialog SHALL say so when the skills differ.

### Curated set, checks and sensitivity test
- **AC-66** (US-6) [unit]: A committed data file SHALL hold 10 curated cases for General Reviewer: at least 6 with a `must_find` expectation and at least 3 with only `must_not_flag` or no expectations; at least 3 from real findings in the public repository `ikachura/dev-digest`, with the source PR in the notes. All cases SHALL satisfy AC-14.
- **AC-67** (US-6) [integration]: `pnpm db:seed` SHALL add the curated cases that are missing, by a fixed id, and never change an existing one.
- **AC-68** (US-6) [unit]: The curated cases SHALL contain no secrets. A key in them SHALL be an obvious fake, with words such as `DEMO_ONLY` and characters that a real key of that provider cannot have, so that secret scanning and push protection do not react.
- **AC-69** (US-6) [live]: Before the sensitivity test, each label of the curated cases SHALL be checked against its diff by the user or the main session, and the check SHALL be recorded in the notes of the case.
- **AC-70** (US-6) [unit]: `pnpm verify:l06` in `server/` SHALL run without Docker and without a network, fail on any real model call, and cover: scoring; the snapshot (AC-21); the dataset version; run states and limits; equality of `eval-ci.ts` and of `knowledge.ts` in both `vendor/shared` copies; AC-66 and AC-68; the existence of this file.
- **AC-71** (US-6) [integration]: Separate `*.it.test.ts` tests SHALL check that the migration applies and that the eval routes answer.
- **AC-72** (US-6) [live]: `docs/retros/ledger.md` SHALL have a sensitivity test on General Reviewer with the curated set, the same dataset version, model and skills, and 5 trials: (1) the baseline; (2) a prompt that also asks for style remarks and unused imports; (3) a deliberately bad prompt that asks only for formatting remarks. The expectation SHALL be written before the runs: (2) lower precision, (3) lower recall. For each run it SHALL give the metrics with their spread, versions and cost.
- **AC-73** (US-6) [live]: In run (3) recall SHALL be at least 20 percentage points below the baseline, and its highest value over the trial rounds SHALL be below the lowest one of the baseline. The result of (2) SHALL be reported as measured, also if the expectation was wrong. Afterwards the baseline prompt SHALL be made current with AC-65.

### States and access
- **AC-74** (US-5) [unit]: WHILE an eval page loads for the first time, it SHALL show placeholders without numbers. IF that load fails, THEN it SHALL show the error with Retry. IF a later read fails, THEN it SHALL keep the shown data and say that it could not be refreshed.
- **AC-75** (US-3) [unit]: IF an agent has no cases, THEN the page and the tab SHALL explain how to make one and disable "Run eval". IF it has cases but no runs, THEN they SHALL say "No runs yet"; IF there are runs but none in the period, THEN "No runs in this period", with the period control still usable.
- **AC-76** (US-2, US-3) [integration]: Every request SHALL see and change only data of the user's workspace; IF an agent, case, run or finding is not in it, THEN the API SHALL answer "not found".
- **AC-77** (US-3) [integration]: WHEN an agent is deleted, its cases and eval runs SHALL be deleted, and a run in progress SHALL start no new trial.
- **AC-78** (US-2) [unit]: Every label and message of the eval pages SHALL come from `client/messages/en/`.

## Requirements of the task
Every scenario, acceptance rule and check of `my-learning/hw-06/task.md` (local, not in git).

| Requirement | Covered by |
|---|---|
| Scenario: accepted or dismissed finding becomes a case | AC-1 to AC-9 |
| Scenario: view and edit a saved expectation | AC-11 to AC-16 |
| Scenario: run the agent on a fixed set | AC-20 to AC-22 |
| Scenario: metrics and number of invalid citations | AC-37 to AC-39, AC-51 |
| Scenario: open the history and compare two configurations | AC-51, AC-54, AC-60 to AC-64 |
| Scenario: model, prompt version, dataset version and cost of each run | AC-51 |
| Accepted gives `must_find`, dismissed gives a draft `must_not_flag` confirmed by the user | AC-3 to AC-5 |
| `POST /agents/:id/eval-runs` with a snapshot of cases and configuration version | AC-20, AC-21 |
| Scoring by same file and shared lines; its limits are in the spec | AC-36 to AC-41, Known limits |
| Tab Evals: cases, history, comparison of two runs | AC-50 |
| Eval Dashboard in the sidebar with the last runs and statuses | AC-46 to AC-48 |
| Acceptance: at least 8 curated cases | AC-66, AC-69 |
| Acceptance: `must_find` and `must_not_flag` work | AC-37, AC-38, AC-41 |
| Acceptance: a case from a finding can be viewed before saving | AC-3, AC-4 |
| Acceptance: a prompt change visibly changes a metric | AC-72, AC-73 |
| Acceptance: mechanical scoring makes no LLM calls | AC-36, AC-70 |
| Acceptance: a run saves dataset version, agent config and model | AC-20 |
| Acceptance: `pnpm verify:l06` is green | AC-70 |
| Tests: scoring; snapshot not changed by a later edit; equal contract copies | AC-70 |
| Tests, optional: migration and routes | AC-71 |
| Optional: Case Editor with diff, expectation, file and lines | AC-10 to AC-15 |
| Optional: trend with tooltip and a warning for different sets | AC-57 to AC-59 |
| `specs/eval-pipeline.md` exists | this file, named by the rules of this repository |

Outside the criteria, because they are about the hand-in: the screenshot of a comparison, the video, and a description of `verify:l06` in the PR. The other two optional tasks are in SPEC-10.

## Known limits
- **Match by lines only:** two different problems on one line count as a match, and the same problem reported on neighbouring lines counts as a miss.
- **Wide ranges:** one finding with a very wide range can touch every expectation of its file.
- **Repeated findings:** several findings on one range raise precision.
- **Unlabelled findings:** a real problem without a label lowers precision until it is labelled (AC-55).
- **Outside the snapshot:** a change in the review engine, or a provider changing a model under the same name, is not detected.
- **Small sets:** with 10 cases one case is 10% of the passed cases; the spread of AC-43 and 5 trials help, but do not prove a small difference.
- **Repository context** is not measured (AC-22).

## Edge cases
| Case | Covered by |
|---|---|
| A finding touches a `must_find` and a `must_not_flag` range: found for recall, wrong for precision, the case fails | AC-37, AC-38, AC-41 |
| The set has no `must_find` expectations: recall is "—" | AC-40 |
| The agent returns no findings: recall 0%, precision and grounding "—" | AC-37, AC-40 |
| A finding with a first line after its last line is read as the same range in the right order | Terms (Touch), as in the grounding gate |
| The seed finding `src/api/public/webhooks.ts:88-91` is outside its diff | AC-14: it cannot be saved with these lines |
| The same finding is saved in two browser tabs | AC-8 |
| A case is edited and then restored to the old content | AC-28: the old dataset version again |
| Only the name, notes or labels change | Terms, AC-28: the same dataset version |
| Two cases have the same content: the same saved case is paired first, the others in the order of the list | AC-64 |
| Two launches for one agent at the same moment | AC-26: one is refused |
| The $1 limit is reached with trials in progress: they finish and can exceed it a little; unknown costs do not count towards it | AC-29 |
| The credits of the provider are used up during a run | AC-30, AC-31 |
| 3 failures in a row after some finished trials: `partial`; without any: `failed` | AC-30, AC-31 |
| The result has characters that the database cannot store: they are removed before saving, so that a paid trial is not lost | AC-31 |
| An agent splits large diffs into one call per file: this is one trial | Terms, AC-27 |
| A disabled agent can be run alone, but not by "Run all agents" | AC-34 |
| The model of an old run no longer exists: "Make vN current" saves it as the editor would, and the next run shows the error | AC-31, AC-65 |
| Many cases, long names, a narrow screen: tables scroll sideways inside the page, long names are cut with the full text available | AC-16, AC-51 |

## Non-functional
- **LLM cost:** at most 50 cases × 5 trials per run and the $1 stop of AC-29; 10 launch requests per minute, checked live because the limit is off in tests. Only a launch calls a model: opening, editing, scoring and comparing cost nothing.
- **Performance:** the number of database queries for `/eval` does not grow with the number of agents or runs.
- **Security:** tenancy by AC-76; prompts, skill texts and diffs of a snapshot are shown only on the eval pages and are not written to logs.
- **Accessibility:** creating, running, cancelling, selecting two runs, comparing and the chart tooltip work with the keyboard; status, pass, fail, "incomplete" and changes are text, not only colour; the chart values are also in the table of runs; a change of status is announced.
- **Compatibility:** changed contracts are the same in both `vendor/shared` copies; ordinary reviews and their prompts do not change.

## Inputs (provenance)
| Input | Provenance | Source |
|---|---|---|
| Findings and decisions | `[deterministic: DB]` | `findings` (`accepted_at`, `dismissed_at`), agent through `reviews.agent_id` |
| Diff, title, description of a PR | `[deterministic: DB]` | `pr_files`, `pull_requests` |
| Cases | `[user]` | table `eval_cases` exists, unused; **new**: link to the finding, PR title and description, typed expectations |
| Curated cases | `[user]` | **new** data file next to `server/src/db/seed-demo-pr.ts`; no import may reach `reviewer-core` |
| Run and snapshot | **new** `[deterministic: DB]` | table `eval_runs` exists as one row per case and is unused; it becomes the run |
| Results of trials | **new** `[LLM: findings]`, then `[deterministic: code]` | **new** table `eval_run_results`; findings and dropped citations from the engine |
| Metrics, dataset version, deltas, banner | **new** `[deterministic: code]` | calculated from the snapshot and the results |
| Configuration of the agent | `[deterministic: DB]` | `agents` and the linked usable skills; `agent_versions` is not enough: it has no skill texts, skill changes do not raise the version, and seeded agents have no first version |
| Period control, line diff of a text | `[reused: SPEC-06, m2-skills-library]` | `PeriodControl`, `VersionDiffModal` |
| Contracts | exist, unused, **new** fields needed | `EvalCase`, `EvalRun` in `knowledge.ts`; `EvalCaseInput`, `EvalRunRecord`, `EvalTrendPoint`, `EvalDashboard` in `eval-ci.ts`; metrics must allow "no value"; `citation_accuracy` keeps its name |
| Routes | **new** | `POST /agents/:id/eval-runs` is named by the task; the plan names the others |
| Labels | exist in part | `client/messages/en/eval.json`, `agents.json`, `shell.json`; "Citation accuracy" becomes "Grounding pass rate" |

## Untrusted inputs
- **Diffs, PR titles and descriptions:** foreign text. They are sent to the model only by AC-24 and shown as plain text.
- **Case names, notes, labels and skill names:** written by users or copied from findings; shown as plain text and never sent to the model as part of a case (AC-23).
- **Findings and errors of a trial:** model or provider output; shown through the existing safe components, only compared by file and line, never run or sent to a model.
- **Expected output JSON and page address:** checked by AC-14, AC-49 and AC-76.

`INJECTION_GUARD` and the untrusted wrapping are used as they are and not changed.

## Design coverage
The screens of the LMS page, as described by the main session; the spec author has not seen images.

| Element or state | Covered by |
|---|---|
| Finding card: Accept, Dismiss | existing |
| Finding card: "Turn into eval case" | AC-1 to AC-3 |
| Finding card: Learn, Reply to author | Non-goal |
| `/eval`: menu item, title, subtitle, "Run all agents" | AC-34, AC-46, AC-78 |
| `/eval`: agent rows with sparkline, metrics, chevron | AC-47 |
| `/eval`: recent runs of all agents | AC-48 |
| Agent page: breadcrumb, "All agents", agent picker, period, "Run eval" | AC-25, AC-49 |
| Agent page: subtitle "5 runs on the 20-trace gold set" | AC-51: runs, dataset version and passed cases |
| Agent page: banner "a new false positive slipped in" | AC-53: without a cause |
| Agent page: cards with delta and sparkline, "Metric trend" | AC-49, AC-52, AC-57 to AC-59 |
| Agent page: runs table with checkboxes | AC-51, AC-60 |
| Compare: old → new with delta, prompt diff, Close | AC-61 to AC-64 |
| Compare: "Promote v7" | AC-65: "Make vN current" |
| Editor tab: tiles, "View full dashboard", cases, buttons, row actions | AC-16, AC-25, AC-50 |
| Case form: name, Diff, PR meta, JSON editor, badge, skeleton | AC-11, AC-12 |
| Case form: Files, "Run on save" | Non-goal |
| Case form: last run, Cancel, Run case, Save | AC-4, AC-17, AC-19 |
| Not drawn: loading, error, no cases, no runs | AC-74, AC-75 |
| Not drawn: running, partial, failed, cancelled | AC-31 to AC-33, AC-51 |
| Not drawn: run details, different case sets, no value | AC-40, AC-54, AC-59, AC-62 |
| Not drawn: many items, long text, narrow screen, keyboard | Edge cases, Non-functional |

## Decisions
The user delegated the answers for this lesson to the main session on 2026-12-26. The main session answered the questions on that day; these are not the user's own words.

| Decision (main session) | Where |
|---|---|
| One diff with a list of expectations; an empty list means "no findings" | Terms, AC-13 |
| Strict precision: unlabelled findings lower it | AC-38 |
| The same engine as a review, without changing repository context | AC-22 |
| The run holds its own snapshot; the dataset version follows the content | AC-20, AC-28 |
| 1, 3 or 5 trials, 3 at first; a case passes only when all trials pass | AC-25, AC-42 |
| Partial runs, 3 failures in a row, Cancel | AC-30 to AC-32 |
| Limits: 50 cases, 64 KB, 4 trials at once, $1 | AC-14, AC-15, AC-27, AC-29 |
| Different case sets: a warning and no changes | AC-59, AC-62 |
| "Make vN current" without skills | AC-65 |
| Nothing is stored before Save | AC-4 |
| 10 curated cases in the normal seed | AC-66, AC-67 |
| Success rule of the sensitivity test | AC-72, AC-73 |
| Smaller defaults, among them the names, places, run details, banner, deletion and `verify:l06` | AC-19, AC-35, AC-45, AC-50, AC-53, AC-54, AC-70, AC-77 |
| Three UX proposals: "Add as expectation", "changed cases only", the mark for a changed configuration | AC-55, AC-56, AC-64 |
| 2026-12-27, from the cross-model review of the plan (X3): refuse a diff with a hunk that declares new-side lines but contains none, or with a header number above 2^31 - 1. A few bytes of it would make the engine loop over up to a billion lines; diffs from git and GitHub never look like this | AC-14 |

| Assumption (spec author, not asked) | Where |
|---|---|
| The PR title goes into the untrusted description block, not into the instruction line as in an ordinary review | AC-24 |
| A `partial` run can be compared, but without changes | AC-60, AC-62 |
| The last result of an edited case is marked and does not count as passed | AC-17 |
| The agent of a saved case cannot be changed | AC-10 |
| "Add as expectation" starts with `must_find`; the user can change it before Save | AC-55 |
| A `cancelled` run shows no metrics in the history, only in its details per trial | AC-51, AC-54 |

## [NEEDS CLARIFICATION]
None.
