# Spec: Multi-Agent Review | Spec ID: SPEC-08 | Status: implemented
Supersedes: —

## Problem and why
One pull request can have security, performance and convention problems at the same time. DevDigest can run several reviewers on it, but only "one or all", one after another, and their results are separate reviews. The user cannot see that two agents mean the same place, where they disagree, or what the whole set cost.

This spec adds one launch of a chosen set of agents that run in parallel, and one page that compares their results.

## Goals / Non-goals

**Goals**
- Choose agents on the PR page or on a Configure page, with time and cost estimated from past runs.
- Run them in parallel; one failure does not stop the others.
- One results page with live statuses, in two views: Columns and Tabs.
- Findings about the same place grouped, with every author and original text kept, and disagreements visible.
- Measured numbers for "1 agent against 3 agents".

**Non-goals**
- "Learn", "Turn into eval case" and "Reply to author": memory and evals do not exist in this fork, and the course author kept only Accept and Dismiss.
- An explanation next to "did not flag": agents do not say why they did not report something.
- Grouping by a model; removing or merging findings in the database.
- A list of old multi-agent runs; a Retry button; a Cancel button on the results page (cancelling stays on the PR page).
- An estimate adjusted to the size of the PR.
- "Compose review", and the menu items Memory, Eval Dashboard and CI Runs.
- Anything in `ci/`, `agent-runner/`, the CI Runs page or the agent CI tab (SPEC-09).

## Terms
- **Multi-agent run** — one launch of a chosen set of agents on one PR. It is the parent of one **agent run** per agent.
- **Finished agent** — its agent run has the status `done`. A run has **ended** when it is `done`, `failed` or `cancelled`.
- **Group** — findings of the finished agents of one multi-agent run about one place (AC-24).
- **Conflict** — a group where a finished agent has no finding, or where the agents' highest severities differ.
- **Commit** — the head commit of the PR whose code was reviewed.

## User stories
- **US-1**: As a user, I want to choose several agents and see the expected time and cost, so that I decide before I pay.
- **US-2**: As a user, I want the agents to run in parallel and to see the status of each, so that I wait less and know what happens.
- **US-3**: As a user, I want to compare the results on one page and come back to them, so that I do not read separate reviews.
- **US-4**: As a user, I want to see where agents agree and disagree, so that duplicates do not distract me and differences are not hidden.
- **US-5**: As a user, I want true numbers and a true PR version, so that I can judge whether more agents are worth it.

## Acceptance criteria (EARS)

### Choosing agents
- **AC-1** (US-1): The Run Review button of the PR page SHALL open a list "Pick agents to run" with a checkbox and an estimated time for every agent, Clear, "Run multi-agent review (N)" and "Configure agents…", which opens `/agents` as today. It replaces the choice "one or all".
- **AC-2** (US-1): The Configure page SHALL let the user choose one PR of the active repository, in the order of the PR list page, and then the agents, each with its name, description and estimated time and cost. WHILE no PR is chosen, it SHALL show "Pick a pull request first" in place of the agents.
- **AC-3** (US-1): In both places all enabled agents SHALL be checked at first; disabled agents SHALL be listed with the mark "disabled", unchecked, and can be chosen. "Select all" SHALL check all enabled agents.
- **AC-4** (US-1): "Run multi-agent review (N)" SHALL show the number of checked agents. It SHALL be disabled WHILE no PR is chosen, fewer than 1 or more than 10 agents are checked, or a launch request is being sent; for more than 10 the limit SHALL be shown as text.
- **AC-5** (US-1): WHERE the PR is merged or closed, both places SHALL show the existing warning and still allow the launch.
- **AC-6** (US-1): The estimate of an agent SHALL be the average duration and the average known cost of its last 5 `done` runs with the source `local`, on any PR. IF there is no such value, THEN "—" SHALL be shown for it.
- **AC-7** (US-1): Next to the run button the Configure page SHALL show the largest time and the sum of the costs of the checked agents, and how many of them have no estimate. IF the estimates cannot be loaded, THEN "—" SHALL be shown and the launch SHALL stay possible.

### Launch and parallel running
- **AC-8** (US-2): `POST /pulls/:id/review` SHALL accept a list `agentIds` of 1 to 10 different agents, create one multi-agent run with one agent run per agent, and return its id with the runs. A repeated id SHALL count once. This SHALL also hold for one agent.
- **AC-9** (US-2): IF `agentIds` is empty, has more than 10 different ids, has an agent that is not in the workspace, or is sent together with `agentId` or `all`, THEN the API SHALL reject the request and create no run.
- **AC-10** (US-2): Requests with `agentId` or `all: true` SHALL keep their request and response and create no multi-agent run.
- **AC-11** (US-2): For every launch, including `all: true`, the system SHALL prepare the diff and the PR intent once and then run the agents in parallel, at most 10 at the same time.
- **AC-12** (US-2): IF one agent fails or is cancelled, THEN the other agents SHALL continue and their results SHALL be saved.
- **AC-13** (US-3): WHEN a launch from either place succeeds, the system SHALL open the results page of the new multi-agent run. IF the request fails, THEN the user SHALL stay in the same place with the choice kept and see the error.

### Navigation
- **AC-14** (US-3): The GLOBAL section of the sidebar SHALL have the item "Multi-Agent Review", which opens `/repos/:repoId/multi-agent` and is marked as active on the results and Configure pages.
- **AC-15** (US-3): That address SHALL show the most recently started multi-agent run of the repository, or the Configure page if there is none. Each multi-agent run SHALL also have its own address.
- **AC-16** (US-3): The results page SHALL have the button "Configure run", which opens the Configure page with the PR and the agents of this run already chosen.
- **AC-17** (US-3): WHERE a PR has a multi-agent run, its page SHALL have a link to the most recently started one.
- **AC-18** (US-3): The address of the results page SHALL hold the view and, in Tabs, the agent, so that a reload keeps them. An unknown view SHALL mean Columns, an unknown agent the first tab.

### Results
- **AC-19** (US-3): The page SHALL show the number and title of the PR, "N agents · parallel", the total time and total cost, and a switch between Columns (first) and Tabs.
- **AC-20** (US-2, US-3): Columns SHALL have one column per agent run, in the order of the agent names, with the name, status, time, cost, score, the severity, title and `file:line` of each finding, their number, and View trace.
- **AC-21** (US-2): WHILE an agent of the shown run is running, the page SHALL read the results again every 2 seconds and show each agent's result when it ends, without a reload.
- **AC-22** (US-2): IF an agent run failed, THEN its column and tab SHALL show "failed" with the saved error, or "no reason was saved"; a cancelled one SHALL show "cancelled". After a server restart, runs that were in progress SHALL be shown as failed, not as running.
- **AC-23** (US-3): Tabs SHALL show, for the chosen agent, its score, summary, time, cost and View trace, and each finding with its category, lines, confidence, explanation, suggested fix, Accept and Dismiss. WHEN the user clicks a finding in Columns, the system SHALL open it expanded in Tabs. Accept and Dismiss SHALL work as on the PR page and be visible in both views.

### Where agents disagree
- **AC-24** (US-4): Two findings SHALL be linked when they are in the same file, share at least one line, and have the same category or similar titles. Titles are similar when the number of shared different words is at least 30% of the different words of the shorter title, without case, punctuation and a fixed list of common words. Findings linked directly or through others SHALL form one group; a finding without links is a group of its own.
- **AC-25** (US-4): WHEN all agents of the run have ended, the page SHALL show under both views the block "Where agents disagree" with all groups. WHILE an agent is running, the block SHALL say that the comparison follows when all agents end.
- **AC-26** (US-4): Each group SHALL show its file and lines, the title of its most severe finding and, for every finished agent, either its highest severity with the original titles of all its findings, or "did not flag". Failed and cancelled agents SHALL not be shown there, and the block SHALL say how many are left out.
- **AC-27** (US-4): Groups SHALL be ordered by the number of agents that flagged them, from high to low, then by highest severity, file and line.
- **AC-28** (US-4): "Show only conflicts" SHALL be off at first; WHILE it is on, only conflicts SHALL be shown. IF there are none, THEN the block SHALL say that the agents agree.
- **AC-29** (US-4): Dismissed findings SHALL stay in their group with a "dismissed" mark; a decision SHALL never change a group or turn a severity into "did not flag".
- **AC-30** (US-4): IF fewer than 2 agents finished, THEN the block SHALL say that there is nothing to compare; IF at least 2 finished without findings, THEN it SHALL say that no agent found a problem.

### Numbers, version and trace
- **AC-31** (US-5): Total time SHALL be the time from the launch to the end of the last agent, saved when the last agent ends. IF it was not saved, for example after a server restart, THEN it SHALL be "—".
- **AC-32** (US-5): Total cost SHALL be the sum of the known costs of the agent runs, with the number of ended runs without a known cost next to it. Costs SHALL follow SPEC-06 AC-13 (`~` for estimates). The page SHALL say that the cost of the PR intent is not included.
- **AC-33** (US-5): The system SHALL save the commit with the multi-agent run only when the diff came from git for that commit. WHEN all agents have ended, the page SHALL show the saved commit, and "the PR has changed since this run" if the PR's saved head is another one; IF no commit is saved, THEN it SHALL say that the reviewed commit is unknown.
- **AC-34** (US-5): WHEN the user clicks View trace, the existing run trace drawer SHALL open for that agent on the same page: with the live log while it runs, and afterwards with the saved trace (tokens, cost, grounding result, prompt parts, raw output).
- **AC-35** (US-5): `docs/retros/ledger.md` SHALL have the results of 3 launches with 1 agent and 3 launches with 3 agents on the same PR, commit and models, where the single agent is one of the three and the PR intent was prepared before. For each launch it SHALL give the input and output tokens, the cost and the total time from the saved runs, and it SHALL state the measured ratios without a target value.

### States
- **AC-36** (US-3): WHILE a page loads for the first time, it SHALL show placeholders without numbers. IF that load fails, THEN it SHALL show the error with Retry. IF a later read fails, THEN it SHALL keep the shown data and say that it could not be refreshed.
- **AC-37** (US-3): IF a multi-agent run does not exist, is in another workspace or has no agent runs left, THEN the API SHALL answer "not found" and the page SHALL say so with a link to the Configure page.
- **AC-38** (US-1): IF the repository has no PRs or the workspace has no agents, THEN the Configure page SHALL say so, with a link to the PR list or to Agents.

## Boundaries of the two features
The lab requires these rules, because this feature (A) and Export to CI (B, SPEC-09) are built in parallel in two worktrees.

| Part | Who may change it |
|---|---|
| `server/src/modules/reviews/`, a **new** server module for multi-agent runs, their tests | A |
| **New** Multi-Agent Review pages under `client/src/app/repos/[repoId]/`, `client/src/app/repos/[repoId]/pulls/`, `client/src/lib/hooks/reviews.ts`, `client/messages/en/runs.json`, `prReview.json` | A |
| `client/src/components/run-trace/` | A; reused, changed only if AC-34 needs it |
| Contracts in both `vendor/shared` copies: `observability.ts`, `review-api.ts`, `RunRequest` in `platform.ts` | A |
| Contract `eval-ci.ts` in both copies, `ci/`, `agent-runner/` with its `README.md`, CI Runs page, agent CI tab | B |

**Shared files, A first, then B:** `client/src/vendor/ui/nav.ts` and `nav.test.tsx`, `client/src/components/app-shell/helpers.ts`, `server/src/modules/index.ts`, `server/src/db/schema/runs.ts`, `server/src/db/migrations/`, `docs/retros/ledger.md`, `e2e/`, and the READMEs of the root, `server/`, `client/` and `e2e/`. Any other file changed by both features is an error.

**Merge order:** (1) the separate PR that adds `agent-runner/`; (2) A with its migration; (3) B, after it was updated from the new `main`, made its own migration and repeated its checks. B makes no migration before A is merged. The navigation is checked again after (3).

**What B may rely on:** the agent of a finding is known through `reviews.agent_id` and `reviews.run_id`; an agent run from CI has no multi-agent run.

**Isolation:** each worktree uses its own database and its own ports; the plan sets the values.

**Checks before the merge of A**
- `server/`: `pnpm typecheck`, `pnpm test` (with the integration tests); from the root `node .agents/skills/onion-architecture/scripts/check-onion.mjs`
- `client/`: `pnpm typecheck`, `pnpm test`
- `mcp/`: `npm run typecheck`, `npm test` (it uses the server contracts)
- `./scripts/e2e.sh`
- Live: three agents on one PR (columns, groups, disagreements, one failed agent, traces), then AC-35

## Edge cases
| Case | Covered by |
|---|---|
| The diff cannot be loaded: all agents of the launch fail with the same error | AC-22, AC-30 |
| The server restarts during a run | AC-22, AC-31 |
| New commits arrive during or after the run | AC-33 |
| The diff came from the stored files, as for the demo PR #482 | AC-33 |
| An agent is edited during a run: its trace shows what was sent; AC-33 is about the code only | AC-34 |
| More than 10 enabled agents: they are all checked, so the user must uncheck some; `all: true` starts 10 and the others follow | AC-4, AC-11 |
| Two launches on one PR at the same time: both run, the later one is "the latest" | AC-15, AC-17 |
| An agent run is deleted in the PR timeline: its column and findings leave the page; after the last one the multi-agent run is not shown | AC-15, AC-17, AC-37 |
| An agent is deleted: its column stays with the name "Deleted agent" | AC-20 |
| One agent has several findings in one group | AC-26 |
| One line, two different problems: two groups; if they are joined by mistake, all original titles are visible | AC-24, AC-26 |
| A failed run may have cost money, but its cost is unknown | AC-32 |
| Many agents or a narrow screen: the columns scroll sideways inside the page | AC-20 |
| The trace is saved a moment after the run ends | AC-34, with the existing Retry of the drawer |

## Non-functional
- **LLM cost:** no new model calls and no change of the review prompt. Estimates, grouping and opening the pages call no model.
- **Connections:** the results page opens at most one live stream, for the open drawer, because a browser normally allows about 6 connections to one HTTP/1.1 server.
- **Security:** every query is limited to the workspace; the existing limit of 10 launch requests per minute stays.
- **Accessibility:** choosing, launching, switching views, opening findings and View trace work with the keyboard; status, severity and "disabled" are text, not only colour; a change of status is announced.
- **Compatibility:** contracts are the same in both `vendor/shared` copies; runs saved before this feature stay readable and belong to no multi-agent run.
- **Text:** all labels come from `client/messages/en/`; the wrong existing ones ("every enabled agent", "fan-out via p-queue") are corrected.

## Inputs (provenance)
| Input | Provenance | Source |
|---|---|---|
| PR, agents, view, decisions | `[user]` | the pages of this feature |
| Findings, score, summary, confidence | `[LLM: existing review of each agent]` | `reviews`, `findings`, after the grounding gate |
| Status, duration, cost, tokens, error | `[deterministic: DB]` | `agent_runs` |
| Estimates, groups, conflicts, totals | **new** `[deterministic: code]` | calculated from saved runs and findings |
| Parent run | table `multi_agent_runs` exists, unused | **new** in it: end time and commit; **new** in `agent_runs`: link to the parent |
| Diff and PR intent | `[reused: m3-intent-layer]` | prepared once per launch |
| Trace, live log | `[reused: run trace drawer]` | `run_traces`, `GET /runs/:id/events` |
| Contracts | `MultiAgentRun`, `AgentColumn`, `Conflict`, `ConflictTake` exist, unused | **new** fields are needed for AC-22, AC-26, AC-29, AC-32, AC-33; `RunRequest` and `ReviewRunResponse` for AC-8 |

## Untrusted inputs
- **Titles, explanations, fixes and summaries of findings:** model output about foreign code. They are shown through the existing safe components and only compared as words; nothing in them is run or sent to a model.
- **PR titles, file paths, agent names and error texts:** shown as plain text.
- **Page address:** anyone can write a link; it is checked by AC-18 and AC-37.

The prompts of the agents keep their existing protection.

## Design coverage
Images `review-1` to `review-5` of the course (local, not in git).

| Element or state | Covered by |
|---|---|
| 1: Run Review, agent list, times, Clear, run button, "Configure agents…" | AC-1, AC-3, AC-4, AC-6 |
| 1: "Compose review" | Non-goal |
| 1: Overview tab cards | existing, not changed |
| 2: title, steps 1 and 2, PR selector, empty state | AC-2 |
| 2: "Run multi-agent review (4)" without a PR | AC-4: disabled |
| 3: agent cards, Select all, times and costs, total | AC-2, AC-3, AC-6, AC-7 |
| 3: text of a card (summary of an old review) | AC-2: the description of the agent |
| 3 to 5: agent icons and colours | decoration; the name identifies the agent |
| 4, 5: "Configure run", title, number of agents, PR, view switch, totals | AC-16, AC-19 |
| 4, 5: "fan-out via worktrees" | AC-19: "parallel" |
| 4: columns, score, findings, their number, View trace | AC-20, AC-34 |
| 5: tabs with scores, summary card, finding card | AC-23 |
| 5: Accept, Dismiss | AC-23 |
| 5: Learn, Turn into eval case, Reply to author | Non-goal |
| 4, 5: "Where agents disagree", "Show only conflicts" | AC-24 to AC-30 |
| 4, 5: only three takes, one of an agent that was not selected | AC-26: every finished agent of the run, no others |
| 4, 5: explanation next to "did not flag" | Non-goal |
| Menu items Memory, Eval Dashboard, CI Runs | Non-goal |
| Not drawn: running, failed, cancelled | AC-21, AC-22 |
| Not drawn: loading, error, empty, not found | AC-36 to AC-38 |
| Not drawn: outdated result, unknown cost | AC-32, AC-33 |
| Not drawn: many agents, narrow screen, keyboard | Edge cases, Non-functional |

## Decisions and assumptions
The main session chose the answers to the questions on 2026-12-26, because the user had told it to decide itself. They are not the user's own words. The main session approved the spec on the same day under that delegation; the user can still change any point.

| Decision (main session) | Where |
|---|---|
| A conflict is a missing finding or a different severity; only finished agents are compared | Terms, AC-25, AC-26 |
| Grouping by file, lines and category or 30% of the title words | AC-24 |
| Every launch with `agentIds` has a parent, also with one agent | AC-8, AC-10 |
| After the launch the results page opens; the PR page has a link back | AC-13, AC-17 |
| The menu opens the latest run; "Configure run" is the only start button | AC-15, AC-16 |
| All enabled agents are checked at first | AC-3 |
| Estimate from the last 5 successful local runs | AC-6, AC-7 |
| All chosen agents at once, at most 10 | AC-4, AC-8, AC-11 |
| No Learn, Turn into eval case, Reply to author | Non-goals |
| The commit is saved only when the diff came from git | AC-33 |
| 3 launches with 1 agent and 3 with 3 agents | AC-35 |
| Extras: a finding opens in Tabs; view and agent are in the address | AC-18, AC-23 |

| Assumption (spec author, not asked) | Where |
|---|---|
| Findings of the same agent can be linked too | AC-24 |
| The block says how many agents are left out of the comparison | AC-26 |
| More than 10 checked agents disable the button; none is unchecked automatically | AC-4 |
| The page address with an unknown agent or view falls back without an error | AC-18 |

## [NEEDS CLARIFICATION]
None.
