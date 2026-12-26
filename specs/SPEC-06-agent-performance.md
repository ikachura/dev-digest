# Spec: Agent Performance and agent Stats | Spec ID: SPEC-06 | Status: implemented
Supersedes: —

## Problem and why
DevDigest saves every review run with its cost, duration and findings, and which findings the user accepted or dismissed. No screen puts this together, so the user cannot say which agents are worth their cost.

This spec adds two views of the same saved data: a Stats tab for one agent, and a global Agent Performance screen for all agents. For the same agent and period both show the same numbers, and the totals can be checked by adding up the rows.

## Goals / Non-goals

**Goals**
- A global Agent Performance screen: four summary cards, a table of agents, cost by agent and by model.
- A Stats tab in the agent editor with the same rules of counting.
- A period of 1 day, 30 days or a custom range on both.
- Honest numbers: unknown is never shown as zero, estimates are marked, small samples are marked.
- From now on, a record of the skills used in each run.

**Non-goals**
- A Stats tab for a skill. Follow-up: a separate spec, which can use the records of AC-30.
- "Most-pulled memory": DevDigest has no memory yet.
- Comparison with the previous period (`-$1.20`, arrows next to the accept rate).
- Model costs outside review runs: PR intent, PR Brief, Onboarding Tour, Conventions.
- Checking the cost against a provider's invoice.
- Filling in the skills, cost or tokens of old runs.
- Runs from CI: the source is shown, but nothing in DevDigest saves CI runs today.
- Demo runs in the seed data, which would mix with real numbers.
- Export, budgets, alerts, a keyboard shortcut for the screen.

## Terms
- **Counted run** — a run of the workspace with the status `done`, `failed` or `cancelled` that started in the period. A run in progress is not counted.
- **Period** — a start and an end moment. *1 day* is the last 24 hours, *30 days* the last 30 × 24 hours, both up to the moment of the answer. *Custom* is from the start of the first chosen day to the end of the last one, in the browser's time zone.
- **Known cost** — a run's saved cost that is not empty; `0` is a known cost. **Billed** — the amount the provider returned with the run. **Estimated** — tokens × list price, calculated by DevDigest (`cost_estimated`).
- **Findings of a run** — the saved findings of the review made by this run. They belong to the period of the run, whenever the user decided on them.
- **Decision** — a finding that is accepted or dismissed. **Accept rate** — accepted / decisions.
- **Small sample** — 1 to 4 decisions.
- **Deleted agents** — all counted runs whose agent no longer exists, taken together.

## User stories
- **US-1**: As a user, I want to compare all agents over a period, so that I know which ones are worth keeping.
- **US-2**: As a user, I want the details of one agent, so that I can understand its numbers and open its runs.
- **US-3**: As a user, I want numbers that add up and say what they are made of, so that I can trust them.
- **US-4**: As a user, I want these views to only read saved data, so that looking at them costs nothing.

## Acceptance criteria (EARS)

### Navigation and period
- **AC-1** (US-1): The sidebar SHALL have a GLOBAL section with the item "Agent Performance", which opens `/agent-performance` and is marked as active there.
- **AC-2** (US-2): The agent editor SHALL have a Stats tab, opened by `?tab=stats`.
- **AC-3** (US-1): Both views SHALL offer the periods 1 day, 30 days and Custom, and SHALL show the start and end of the period of the shown data in the browser's time zone.
- **AC-4** (US-1): The page address SHALL hold the chosen period, so that a reload keeps it. IF the address has no period or one that AC-5 does not allow, THEN the view SHALL use 30 days.
- **AC-5** (US-1): IF a custom range has an empty date, a start day after the end day, an end day after today, or more than 366 days, THEN the view SHALL show the reason next to the dates, send no request and leave the shown data and its period unchanged; the API SHALL reject a start that is not before the end and a range of more than 367 × 24 hours with a 422 answer.

### Rules of counting (both views)
- **AC-6** (US-3): For the same agent, the same period boundaries and the same saved data, runs, failed runs, cost, average cost, average duration, accepted findings, decisions and accept rate SHALL be equal in the Stats tab, in the agent's row on the dashboard and in the two API answers, compared before rounding. The contracts `AgentStats` and `AgentPerf` SHALL describe these values with the same names, units and meaning.
- **AC-7** (US-3): All numbers of one answer SHALL come from the same period boundaries and the same state of the saved data.
- **AC-8** (US-3): Runs SHALL be the number of counted runs; WHERE at least one of them has the status `failed`, the number of failed runs SHALL be shown next to it.
- **AC-9** (US-3): Total cost SHALL be the sum of the known costs of the counted runs, and Avg cost that sum divided by the number of counted runs with a known cost. IF no counted run has a known cost, THEN both SHALL be "—".
- **AC-10** (US-3): Avg duration SHALL be the average saved duration of the counted runs with the status `done`; IF there is none, THEN it SHALL be "—".
- **AC-11** (US-3): Accept rate SHALL be shown as a whole percentage together with its accepted findings and decisions, for example "78% · 7 of 9". IF there are no decisions, THEN it SHALL be "—" with "no decisions", not 0%.
- **AC-12** (US-3): WHERE an accept rate is made from a small sample, the system SHALL mark it with the text "small sample" everywhere it is shown.
- **AC-13** (US-3): Every cost that contains an estimated amount SHALL have the prefix `~`, and every cost SHALL use the number format of the existing run cost (4 decimals below $1), also in the charts.
- **AC-14** (US-3): Next to the total cost of either view the system SHALL show three values: the billed sum, the estimated sum, and the number of counted runs without a known cost, which are not in the total. It SHALL say that estimates are made by DevDigest, that billed amounts are reported by the provider and not checked against an invoice, and that only review runs are included.

### Agent Performance screen
- **AC-15** (US-1): The screen SHALL show four cards: Total runs, Total cost, Avg accept rate and Most-active agent. Total runs SHALL include a line of the runs per interval of AC-28.
- **AC-16** (US-1): Avg accept rate SHALL be all accepted findings divided by all decisions of the counted runs, not the average of the agents' percentages.
- **AC-17** (US-1): Most-active agent SHALL be the existing agent with the most counted runs, shown with its runs and accept rate; of agents with equal runs it SHALL be the one whose last counted run started later. Deleted agents SHALL never be shown there; IF only they have counted runs, THEN the card SHALL show "—".
- **AC-18** (US-1): The table SHALL have the columns Agent, Runs, Avg cost, Avg duration, Accept rate, Last run and View, and one row for every existing agent of the workspace, also a disabled one. Last run SHALL be the start of the agent's last counted run.
- **AC-19** (US-1): IF an existing agent has no counted runs while others have, THEN its row SHALL say "No runs in this period" and show "—" in place of the cost, duration, accept rate and last run.
- **AC-20** (US-3): WHERE there are counted runs of deleted agents, the table SHALL show them in one row "Deleted agents", always last and without View, and the totals SHALL include them.
- **AC-21** (US-1): The user SHALL be able to sort the table by Runs, Avg cost and Accept rate in both directions; at first it SHALL be sorted by Accept rate from high to low. Rows with "—" in the sorted column SHALL come after the others in both directions; rows with equal values SHALL be ordered by runs from high to low and then by name.
- **AC-22** (US-3): WHILE the table is sorted by Accept rate, in either direction, agents with at least 5 decisions SHALL come first, then agents with a small sample, then agents without decisions.
- **AC-23** (US-1): WHEN the user expands a row that has counted runs, the system SHALL show its last 5 counted runs, newest first, each with its start, status, duration and cost.
- **AC-24** (US-2): WHEN the user clicks View or the agent's name, the system SHALL open the Stats tab of that agent with the same chosen period.
- **AC-25** (US-3): The cost breakdown SHALL have two parts, by agent and by model, each with a chart and a list of all its items. The sum of the items' known costs SHALL be equal to Total cost in each part, compared before rounding.
- **AC-26** (US-3): The part by agent SHALL have the item "Deleted agents" when they have counted runs. The part by model SHALL use the provider and model saved with the run, not the agent's present settings, and the item "Unknown model" for runs without a saved model. An item without a known cost SHALL be listed with "—" and have no segment in the chart.

### Stats tab
- **AC-27** (US-2): The tab SHALL show four cards: Total runs with a line of the runs per interval of AC-28, Avg cost with the total cost and the parts of AC-14, Avg duration, and Accept rate.
- **AC-28** (US-2): The tab SHALL show the findings of the counted runs by severity (critical, warning, suggestion) as one stacked bar per interval. An interval SHALL be 4 hours for a period of up to 48 hours, 24 hours for a period of up to 14 × 24 hours, and 7 × 24 hours for a longer one. Intervals SHALL be counted back from the end of the period, so the oldest one may be shorter; an interval without findings SHALL stay as an empty place.
- **AC-29** (US-2): The tab SHALL show the number of findings of the counted runs per category. Accepted, dismissed and undecided findings SHALL all be included here and in AC-28.
- **AC-30** (US-2): WHEN a run has read its agent's skills, the system SHALL save with the run the id and name of exactly the skills whose text it sends to the model, or an empty list if there are none. A run saved before this feature, or ended before it read the skills, SHALL have no such record.
- **AC-31** (US-2): The Most-used skills card SHALL show, for each recorded skill, the share of the counted runs with a record that used it, from high to low, and "N of M runs have this data". A skill SHALL be one item also after it was renamed, with the name from its newest counted run. IF no counted run has a record, THEN the card SHALL say that skills are recorded only for new runs.
- **AC-32** (US-2): The run history SHALL list the counted runs of the agent, newest first, with the start, status, PR number, tokens, cost, number of findings, source (local or CI) and View trace. It SHALL show 20 runs at first and 20 more on each "Show more".
- **AC-33** (US-2): For a `failed` or `cancelled` run the history SHALL show "—" for tokens; for a run whose PR no longer exists it SHALL show "—" for the PR.
- **AC-34** (US-2): WHEN the user clicks View trace, the system SHALL open the existing run trace drawer for that run on the same page; IF the run has no saved trace, THEN the system SHALL say so.

### States
- **AC-35** (US-3): WHILE the data of the chosen period is loading for the first time, either view SHALL show placeholders without any number, and SHALL not show numbers of another period.
- **AC-36** (US-3): IF loading fails and there is no data for the chosen period, THEN the view SHALL show the error with a Retry button, and no cards, table, charts or zeros.
- **AC-37** (US-3): IF a repeated read of the same period fails, THEN the view SHALL keep the data it shows and say that it could not be refreshed.
- **AC-38** (US-1): IF the workspace has no finished run at all, THEN the dashboard SHALL show the empty state "No finished agent runs yet" with a text on how to run a review, and no cards, table or charts.
- **AC-39** (US-1): IF the workspace has finished runs but none in the period, THEN the dashboard SHALL show "No runs in this period" in place of the cards, table and charts, with the period control still usable.
- **AC-40** (US-2): IF the agent has no counted runs, THEN its Stats tab SHALL show "No runs in this period" in place of the cards, charts and history, with the period control still usable.
- **AC-41** (US-2): IF the counted runs have no findings, THEN the severity and category cards SHALL say "No findings in this period" and show no chart.

### Reading only
- **AC-42** (US-4): Opening, reloading, changing the period, sorting, expanding a row and showing more runs SHALL start no review and no model call, send no request to GitHub, and change nothing in the database.
- **AC-43** (US-3): WHEN the user opens either view, the system SHALL read the data again, so that a run that ended or a decision made before that is included.
- **AC-44** (US-4): Both API answers SHALL include only data of the user's workspace; IF the agent of the Stats request is not in it, THEN the API SHALL answer "not found".
- **AC-45** (US-1): Every label and message of the two views SHALL come from `client/messages/en/`.

## Requirements of the task
| Requirement or acceptance rule of the homework | Covered by |
|---|---|
| Agent Performance in the Global sidebar | AC-1 |
| 1 day, 30 days, custom range | AC-3 to AC-5 |
| Total runs, Total cost, Avg accept rate, Most-active agent | AC-15 to AC-17 |
| Table: Agent, Runs, Avg cost, Avg duration, Accept rate, Last run, View | AC-18 |
| Cost by agent and by model; both add up to the total, the total to the runs | AC-9, AC-20, AC-25, AC-26 |
| Same API and rules as Stats; same numbers for one agent and period | AC-6, AC-7 |
| Loading, empty and error states; no invented zeros | AC-9 to AC-11, AC-35 to AC-41 |
| No model calls; reload, sorting and expanding start nothing | AC-42 |
| Denominator of the accept rate and number of runs in the period | AC-8, AC-11 |
| Sorting only with enough decisions, or a mark for a small sample | AC-12, AC-22 |
| Most-active agent by the number of runs in the period | AC-17 |
| An agent without runs and an empty dashboard differ | AC-19, AC-38, AC-39 |
| Clear what is an estimate and what is billed | AC-13, AC-14 |

Outside the criteria, because they are about the hand-in: a separate pull request and the demo.

## Edge cases
| Case | Covered by |
|---|---|
| A failed run: its cost and tokens are not saved today, though money may have been spent. It counts as a run without a known cost | AC-9, AC-14, AC-33 |
| A run in progress is counted after it ends, in the period of its start | Terms, AC-43 |
| A free model: the cost is $0.0000, not "—" | AC-9, AC-13 |
| Rounded amounts on the screen may differ from the rounded total in the last digit; the exact values do not | AC-6, AC-25 |
| An agent changed its model during the period: its cost is split between the models | AC-26 |
| Two agents were deleted, also with the same name: one common row | AC-20 |
| The repository or PR was removed: its findings are deleted with it, the run and its cost stay, so decisions can become fewer | AC-11, AC-33 |
| The user deletes a run in the timeline: the run, its cost and findings leave both views | AC-43 |
| A finding accepted today in a run of last month belongs to last month | Terms |
| A decision is taken back: the finding is no longer a decision | AC-11 |
| A review without a run, such as the seed review of PR #482, is not included | Terms |
| Exactly 4 and exactly 5 decisions: a small sample and not a small sample | AC-12, AC-22 |
| The total accept rate of all agents is from fewer than 5 decisions | AC-12 |
| 1 day and 30 days move with time: a run on the edge may be in one view and not in the other when they are opened at different moments; the shown boundaries explain it | AC-3, AC-6 |
| A day of 23 or 25 hours when the clock changes | Terms, AC-5 |
| A skill was deleted or renamed after the run | AC-31 |
| Hundreds of runs of one agent | AC-32 |

## Non-functional
- **LLM cost:** 0 model calls; the prompt of a review does not change because of AC-30.
- **Performance:** the number of database queries for one dashboard answer does not grow with the number of agents or runs.
- **Security:** the texts of findings, prompts and traces are not part of the two answers.
- **Accessibility:** period, sorting, expanding, View and View trace work with the keyboard; the sort direction and the expanded state are announced; every chart has its values as text; "small sample", failed and estimated are text, not only colour.
- **Compatibility:** changed contracts are the same in both `vendor/shared` copies. Traces and runs saved before this feature stay readable.

## Inputs (provenance)
| Input | Provenance | Source |
|---|---|---|
| Runs: agent, PR, start, status, provider, model, duration, tokens, source | `[deterministic: DB]` | `agent_runs`; `agent_id` becomes empty when the agent is deleted |
| Cost and whether it is an estimate | `[reused: m1-run-cost-badge]` | `agent_runs.cost_usd`, `cost_estimated` |
| Findings, severity, category, decisions | `[deterministic: DB]` | `findings` (`accepted_at`, `dismissed_at`) through `reviews.run_id`; a finding cannot be accepted and dismissed at once |
| Agents, names | `[deterministic: DB]` | `agents` |
| Skills used in a run | **new** `[deterministic: run]` | saved by AC-30; today a trace has only the joined text of the skills |
| Trace | `[reused: run trace drawer]` | `run_traces` |
| Routes | **new** | `GET /agents/performance`, `GET /agents/:id/stats`: named in the contracts, not implemented |
| Contracts | exist, unused, **new** fields needed | `AgentPerf` in `productionize.ts`, `AgentStats` in `observability.ts`; neither has the period, billed and estimated sums, runs without a cost, or failed runs |
| Labels | exist in part | `agentPerformance.json`, `shell.json`, `agents.json`; the columns Findings and Trend in the first one are not used here |
| Period, sorting, expanding | `[user]` | the two views |

## Untrusted inputs
- **Names of agents, skills and models:** written by the user or imported; shown as plain text.
- **Categories and severities of findings:** they come from model output; shown as plain text and only counted.
- **Period in the page address and in the request:** anyone can write a link; it is checked by AC-4 and AC-5.

Nothing here is sent to a model.

## Design coverage
Two mockups of the course (`ScreenAgentPerf` and `StatsTab`), which are not in this repository. Their total cost does not equal the sum of the agents; AC-25 applies instead.

| Element or state | Covered by |
|---|---|
| Dashboard: title and subtitle | AC-1, AC-45 |
| Period button "30 days" | AC-3 |
| Card Total runs with a line | AC-8, AC-15 |
| Card Total cost | AC-9, AC-14, AC-15 |
| Card Avg accept rate with a ring | AC-11, AC-12, AC-16 |
| Card Most-active agent with runs and accept rate | AC-17 |
| Changes: `-$1.20`, `-$0.01`, arrows at the accept rate | Non-goal |
| Table, "Accept ↓", View | AC-18, AC-21, AC-24 |
| Agent icon and its colour | decoration; the name identifies the agent |
| Expanded row: line, "last 5 runs", averages | AC-23, as a list; the mockup does not say what the line shows |
| Cost breakdown by agent and by model | AC-25, AC-26 |
| Stats: four cards | AC-27 |
| Stats: Most-used skills | AC-30, AC-31 |
| Stats: Most-pulled memory | Non-goal |
| Stats: Findings by severity with a legend, by category | AC-28, AC-29 |
| Stats: Run history, View trace | AC-32 to AC-34 |
| Editor tabs Evals and CI | other features, not added here |
| Not drawn: custom range and its errors | AC-3, AC-5 |
| Not drawn: loading, error, empty | AC-35 to AC-41 |
| Not drawn: agent without runs, deleted agents, small sample, unknown cost | AC-9, AC-12, AC-19, AC-20 |
| Not drawn: many runs | AC-32 |
| Not drawn: keyboard | Non-functional (accessibility) |
| Not drawn: long names, narrow screen | no special behaviour |

## Assumptions
The user confirms these by approving the spec. They were not answers to a question.

| Assumption | Where |
|---|---|
| 1 day and 30 days are the last 24 and 720 hours, not calendar days; 30 days is the default; a custom range is whole days in the browser's time zone, at most 366 | Terms, AC-4, AC-5 |
| A finding belongs to the period of its run, not of the decision | Terms |
| Avg accept rate is made from all decisions together | AC-16 |
| Equal numbers of runs: the agent that ran last is the most active | AC-17 |
| First sorting by accept rate; "Deleted agents" is always the last row | AC-20, AC-21 |
| An expanded row shows a list of 5 runs in place of the line of the mockup | AC-23 |
| Intervals of 4 hours, 24 hours and 7 days | AC-28 |
| Run history in steps of 20 | AC-32 |
| No demo runs in the seed data | Non-goals |

## [NEEDS CLARIFICATION]
None.
