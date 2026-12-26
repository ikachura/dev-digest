# Plan: Agent Performance and agent Stats | Spec: SPEC-06 | Mode: multi-agent
File: specs/SPEC-06-agent-performance.plan.md

### Summary
One new server module, `agent-performance`, reads the finished runs of a period in one read-only snapshot and turns them into numbers with one set of pure functions. `GET /agents/performance` and `GET /agents/:id/stats` both use these functions, so the same agent and period give the same values. Runs also start to record the skills they used, in a new nullable column. The client gets shared metric components, a `/agent-performance` page and a Stats tab. What and why: [SPEC-06](SPEC-06-agent-performance.md).

### Basis
`specs/SPEC-06-agent-performance.md`, Status: approved. No `[NEEDS CLARIFICATION]` markers. The spec can be built as written, and no criterion has to change.

### Decisions

**Questions the planner answered itself.** The caller said that the user gave the main session authority to answer these and asked for no stop. The answers are the planner's recommendations, not the user's words.

| # | Question | Chosen answer | Reason |
|---|---|---|---|
| Q1 | AC-42 allows no GitHub request and no database change. But the app frame loads `GET /repos/:id/pulls` on every page and again every 60 s for the sidebar badge. That route calls GitHub and writes pull requests (`client/src/components/app-shell/hooks/useShellContext.ts:30`, `client/src/lib/hooks/core.ts:114`, `server/src/modules/pulls/routes.ts:46`). Exempt the frame, or stop this load? | Stop it on the two views (D12) | Only this meets AC-42 as written. Cost: the "Pull Requests" badge shows the last loaded number there, or no number after opening the view directly |
| Q2 | Where to save the skills of a run: in the trace or on the run row? | Run row (D3) | The trace is written at the end and may be missing. Reading the statistics would also mean loading every whole trace |
| Q3 | Run history: page it from the API, or send all runs of the period at once? | All at once; the client shows 20 more per click (D8) | One snapshot (AC-7), no request on "Show more". Size is measured in U2.9 |
| Q4 | Custom range: load on every date change, or on Apply? | Apply button; the reason for an invalid range shows at once (D14) | Half-typed dates would load ranges nobody asked for |
| Q5 | The trace drawer shows "No findings for this run" when it gets no findings. What should it show from the Stats tab? | The run's real findings from the existing `GET /pulls/:id/reviews`; while they are unknown the section is hidden (D13) | Otherwise the drawer would show a false zero |
| Q6 | Clicking another agent in the editor's list drops the period from the address. Keep it? | Keep it (D15) | Agents are compared over one period |
| Q7 | Add an e2e flow? | One short flow (U6) | The seed has no runs, so the empty state is the same every time |

**Technical decisions**
- **D1** *from code* — New module `server/src/modules/agent-performance/`. Its repository reads `agents`, `agent_runs`, `reviews`, `findings` and `pull_requests` itself, because one snapshot (AC-7) needs one transaction. Other modules read several tables the same way (`smart-diff/repository.ts`).
- **D2** *from spec* (AC-7, AC-42) — Each answer is read in one transaction with `isolationLevel: 'repeatable read', accessMode: 'read only'`. Period boundaries are fixed before it starts.
- **D3** *from spec* (AC-30) — New nullable column `agent_runs.skills` (jsonb, `{id, name}[]`). `null` = no record, `[]` = no skills. It is written right after the executor reads the skills, so a run that fails or is cancelled later keeps it. A run that was cancelled before that point does not read them.
- **D4** *from code* — `AgentsService.promptSkills` returns `{id, name, text}[]` from one read. Calling `usableSkills` as well (`agents/service.ts:172`) would be a second read, and the record could differ from what was sent.
- **D5** *from spec* (AC-6) — SQL only selects and counts findings per run. All rules are pure functions in `performance.domain.ts`, used by both routes.
- **D6** *assumption* — Costs are JavaScript doubles. The same agent's values come from the same rows in the same order, so they are exactly equal. Sums of different groupings (AC-25) are compared with a tolerance of 1e-9 USD.
- **D7** *from spec* (Terms) — A period is `[start, end)`. The server computes `1d` and `30d`. For a custom range the client sends the start of the first day and the start of the day after the last one. An end at exactly midnight is shown as 23:59 of the day before.
- **D8** *assumption* — `history` holds all counted runs of the agent; each dashboard row holds its last 5. Expanding and "Show more" send nothing.
- **D9** *from spec* (AC-25) — The API returns `cost_by_model`. The part by agent is made from the table rows, which already hold the same values, so there is no second copy.
- **D10** *from code* — `AgentStats` and `AgentPerf` are used nowhere, so their fields are replaced. `StatPoint` and `PerfCostSegment` lose their only user and are removed.
- **D11** *from spec* (AC-29, AC-32) — "Findings" in the history is the number of saved findings, not `agent_runs.findings_count`. It then always agrees with the charts.
- **D12** *Q1* — `AppShell` gets `syncPulls` (default `true`). With `false`, `usePulls` is disabled and only shows cached data.
- **D13** *Q5, from spec* (AC-34) — `RunTraceDrawer` moves to `client/src/components/run-trace/`, because two routes use it. A 404 says that the run has no saved trace; any other error says that the trace could not be loaded. Both have a Retry button, because a run is marked finished or cancelled before its trace is saved.
- **D14** *Q4* — Dates are kept as a draft. Opening Custom fills it with the days of the shown period.
- **D15** *Q6* — Links between agents keep the current query string and set `tab`.
- **D16** *from code* — Moments are formatted in the browser's time zone, passed explicitly as in `RunHistory/useWhenLabel.ts:19`. next-intl alone would use the server's.
- **D17** *from code* — The API returns `null` for the agent or model name of the special items. "Deleted agents" and "Unknown model" are client strings (AC-45).
- **D18** *assumption* — No new index now. U2.9 measures a worst case first.

### Design

**Data** — `server/src/db/schema/runs.ts`: `skills: jsonb('skills').$type<RunSkill[]>()`, nullable, no default. One generated migration (0017). No backfill.

**Contracts** — canonical in `server/src/vendor/shared`, byte-identical copy in `client/src/vendor/shared`.

`contracts/observability.ts`:
```ts
RunSkill          = { id, name }
MetricsPeriod     = { start, end }                       // ISO; start included, end not
AgentRunMetrics   = { runs, failed_runs,                 // int
                      total_cost_usd, billed_cost_usd, estimated_cost_usd,   // number | null
                      runs_without_cost,                 // int
                      avg_cost_usd, avg_duration_ms,     // number | null
                      accepted, decisions,               // int
                      accept_rate }                      // 0..1 | null
MetricsInterval   = { start, end, runs, critical, warning, suggestion }      // oldest → newest
MetricsRun        = { run_id, started_at, status: 'done'|'failed'|'cancelled', duration_ms|null, cost_usd|null, cost_estimated }
AgentStats        = AgentRunMetrics + { agent_id, agent_name, period, intervals: MetricsInterval[],
                      findings_by_category: { category, count }[],
                      skills: { runs_with_data, items: { id, name, runs, share }[] },
                      history: (MetricsRun + { pr_id|null, pr_number|null, tokens_in|null, tokens_out|null, findings_count, source: 'local'|'ci' })[] }
```
`contracts/productionize.ts`:
```ts
AgentPerfGroup    = AgentRunMetrics + { last_run_at|null, recent_runs: MetricsRun[] }    // at most 5, newest first
AgentPerfRow      = AgentPerfGroup + { agent_id, agent_name }
ModelCost         = { provider|null, model|null, runs, total_cost_usd|null, estimated_cost_usd|null }
AgentPerf         = { period, has_finished_runs, summary: AgentRunMetrics, most_active_agent_id|null,
                      intervals: MetricsInterval[], agents: AgentPerfRow[], deleted_agents: AgentPerfGroup|null, cost_by_model: ModelCost[] }
```
`billed_cost_usd` / `estimated_cost_usd` are `null` when no run has a known cost of that kind. A cost gets `~` when its `estimated_cost_usd` is not `null`; for one run, when `cost_estimated` is true.

**API**

| Route | Query | Answers |
|---|---|---|
| `GET /agents/performance` | nothing (= 30 days), `period=1d`, `period=30d`, or `from` + `to` (ISO with offset) | 200 `AgentPerf`; 422 |
| `GET /agents/:id/stats` | the same | 200 `AgentStats`; 404 agent not in the workspace; 422 |

422 for: `from` without `to` or the reverse, either together with `period`, start not before end, more than 367 × 24 h, or a bad agent id. No finding text, prompt, trace or run error is in the answers.

**Core/pipeline** — `run-executor.ts`: read skills once → save `{id, name}` → continue. The prompt text does not change.

**UI**
- `/agent-performance` (new route): header with the period control, four cards, table, cost breakdown. Strings: `agentPerformance.json`.
- `/agents/:id?tab=stats`: period control, four cards, skills, severity chart, categories, history, trace drawer. Strings: `agents.json`, block `stats`.
- Shared by both: `client/src/components/agent-metrics/`. Strings: `agentMetrics.json` (new).
- Address: `period=1d`, `period=30d`, or `period=custom&from=YYYY-MM-DD&to=YYYY-MM-DD`.
- States: placeholders, first-load error and refresh notice are in the shared `MetricsView`. The empty states belong to each view.

### Work units

```
U1 — Contracts, skills column, record of a run's skills   agent: implementer-backend   wave: 0
depends_on: —
covers: AC-6 (contracts), AC-30; Compatibility; LLM cost (prompt unchanged)
model: opus — contract and schema that every other unit builds on
owns (create/modify):
  server/src/vendor/shared/contracts/{observability.ts,productionize.ts} [edit]
  client/src/vendor/shared/contracts/{observability.ts,productionize.ts} [edit, byte-identical copies]
  server/src/db/schema/runs.ts [edit]
  server/src/db/migrations/0017_*.sql and server/src/db/migrations/meta/* [new/edit, only by `db:generate`]
  server/src/modules/agents/{helpers.ts,service.ts} [edit]
  server/src/modules/reviews/{run-executor.ts,repository.ts} [edit], server/src/modules/reviews/repository/run.repo.ts [edit]
  server/test/{agent-skills,run-executor-context,run-executor-intent,contracts}.test.ts [edit]
  server/test/reviews.it.test.ts [edit]
reads (do not edit): the spec, server/src/db/schema/{agents,reviews}.ts, server/src/modules/project-context/service.ts,
  server/test/helpers/{pg,runs}.ts
provides:
  the contracts in "Design"; column agent_runs.skills
  AgentsService.promptSkills(agentId) → { id, name, text }[]
  ReviewRepository.saveRunSkills(runId, skills: RunSkill[]) → void
consumes: —
skills: zod, postgresql-table-design
steps:
  1. Grep the new contract names for collisions in the shared barrel. Change both contract files, copy them byte for byte.
  2. Add the column (type-only import from @devdigest/shared, as in schema/reviews.ts) and run `db:generate`. Do not apply it to the dev DB.
  3. toPromptSkills returns { id, name, text }; `text` is the same `formatSkill` string as today. Leave usableSkills alone.
  4. Executor: directly before promptSkills, throw RunCancelledError if runBus.isCancelled(runId): a queued run can be cancelled before its turn.
     Then read once, await saveRunSkills in the same try, and pass the texts to reviewPullRequest. The save has no status condition. completeAgentRun does not touch `skills`.
  5. The fake repositories in the three executor tests need saveRunSkills, or every run in them fails.
done when:
  U1.1 check-shared-sync.sh passes; contracts.test.ts parses one full AgentStats and one full AgentPerf, with nulls and with deleted agents, and
       checks that every key of AgentRunMetrics is in AgentStats, AgentPerfRow and AgentPerf.summary (AC-6).
  U1.2 The migration only adds one nullable column.
  U1.3 A run with one usable, one disabled and one unsafe skill saves exactly the usable one, with id and name; a run without skills saves [] (AC-30).
  U1.4 A run that fails before the skills are read (no provider) saves nothing; one that fails in the model call keeps its record (AC-30).
       A queued run cancelled before its turn never calls promptSkills, saves nothing and ends as cancelled; one cancelled after the save keeps its record.
  U1.5 The existing prompt assertions in agent-skills.test.ts pass with unchanged expected texts.
  U1.6 reviews.it.test.ts: after a real run the row holds the linked skill; a run row inserted without the field reads as null.
verify:
  srv typecheck && srv exec vitest run test/agent-skills.test.ts test/contracts.test.ts run-executor
  itenv srv exec vitest run test/reviews.it.test.ts --reporter=verbose     # must run, not be skipped
  onion && bash "$ROOT/scripts/check-shared-sync.sh" && cli typecheck
```

```
U2 — Module agent-performance: counting rules and both routes   agent: implementer-backend   wave: 1
depends_on: U1
covers: AC-5 (API), AC-6 to AC-11, AC-15 to AC-20, AC-23, AC-25 to AC-29, AC-31 to AC-33, AC-38, AC-39 (their data), AC-42 (API), AC-43 (API), AC-44; Performance, Security
model: opus — new queries and the rules both views depend on
owns (create/modify):
  server/src/modules/agent-performance/{routes.ts,service.ts,repository.ts,performance.domain.ts,constants.ts} [new]
  server/src/modules/index.ts [edit]
  server/test/agent-performance-domain.test.ts [new]
  server/test/agent-performance.it.test.ts [new]
reads (do not edit): the spec, everything U1 owns, server/src/modules/smart-diff/{routes,service,repository}.ts, server/src/modules/_shared/{context,schemas}.ts,
  server/src/db/{client.ts,schema/runs.ts,schema/reviews.ts}, server/src/platform/errors.ts, server/src/app.ts,
  server/test/{workspace-scoping.it.test.ts,smart-diff-routes.test.ts}, server/test/helpers/pg.ts
provides: GET /agents/performance, GET /agents/:id/stats
consumes: the contracts and the column of U1
skills: zod, security
steps:
  1. Write the domain tests from the ACs with plain rows and see them fail.
  2. repository.ts: one private query for counted runs (workspace, status done/failed/cancelled, ran_at in [start, end), optional agent), newest first with id as
     the tie-break. Left join the PR by id AND workspace_id and take its id and number from the joined row; left join one grouped subquery: findings per run through reviews.run_id, with reviews.workspace_id in the condition.
     The dashboard reads agents, runs and "any finished run at all"; Stats reads the agent, runs and findings per category. No query inside a loop (D2).
  3. performance.domain.ts takes plain rows, not Drizzle types: metrics, intervals counted back from the end, recent runs, most active agent, models, skills.
     The rows are newest first, so the first row of an agent is its last run and the first name of a skill is its newest name.
  4. Tokens are null for failed and cancelled runs (AC-33). A finding with accepted_at or dismissed_at is a decision.
  5. routes.ts: the query schema with the rules of "API"; 404 through NotFoundError; answers go through `.parse` of the contract. One line in modules/index.ts.
done when:
  U2.1 Known cost 0 counts as known; null does not; billed and estimated are separate; no known cost gives null for every cost value (AC-9, AC-14).
  U2.2 Duration only from `done` runs; accept rate null without decisions; the total rate comes from all decisions (AC-10, AC-11, AC-16).
  U2.3 Intervals: 6 for 24 h, 12 for 48 h, 24-hour ones from just above 48 h to 14 × 24 h, 7-day ones above; 30 days gives 5 with the oldest shorter;
       a run exactly at the start is in the first, one on an inner boundary is in the later interval, one at the end is not counted; the sum over intervals equals runs and findings (AC-15, AC-28).
  U2.4 Most active: a tie goes to the later run; deleted agents never win; only deleted agents gives null (AC-17).
  U2.5 Two deleted agents become one group; disabled agents and agents without runs have rows; last_run_at and at most 5 recent runs (AC-18 to AC-20, AC-23).
  U2.6 Models come from the run; an agent that changed its model is split; a run without a model is its own item. Sums by agent (with deleted) and by
       model equal the total within 1e-9 (AC-25, AC-26).
  U2.7 Skills: share of runs with a record, renamed skill as one item with its newest name, sorted by share then name, none recorded gives runs_with_data 0 (AC-31).
  U2.8 Integration, real Postgres, the same `from`/`to` for both routes: every key of AgentRunMetrics is identical for the agent (AC-6). Running runs, a review
       without a run and another workspace's runs, reviews and agents are absent; its agent gives 404 (AC-44). A run that points to another workspace's PR has null pr_id and pr_number. A run whose PR was deleted has null PR and its cost
       stays (AC-33). A finding accepted between two reads changes the second answer (AC-43). Every 422 of "API", and 367 × 24 h exactly passes (AC-5).
       Row counts and the runs, reviews and findings are unchanged after both reads, with 0 calls of the mock LLM and GitHub clients (AC-42).
       Marker texts in finding titles, rationales, traces and run errors are in neither answer.
       Accepted, dismissed and undecided findings in three categories and two neighbouring intervals: exact count per category and per severity and interval,
       and both sums equal the sum of findings_count in the history (AC-28, AC-29).
  U2.9 The number of statements is the same with 2 and with 40 agents, counted with a Drizzle `logger` on the fixture's connection. One-off measurement, not kept
       as a test: 10,000 runs in the period, 2,000 of one agent, 50,000 findings. Report time and answer size of both routes. Above 1 s or 2 MB: stop and
       report to the main session before adding an index or paging (D8, D18).
verify:
  srv typecheck && srv exec vitest run test/agent-performance-domain.test.ts
  itenv srv exec vitest run test/agent-performance.it.test.ts --reporter=verbose     # must run, not be skipped
  onion
```

```
U3 — Shared client parts: menu, period, metric components, trace drawer   agent: implementer-frontend   wave: 1
depends_on: U1
covers: AC-1, AC-3 to AC-5, AC-8, AC-9, AC-11 to AC-14, AC-34 (drawer), AC-35 to AC-37, AC-42 (frame), AC-43, AC-45; Accessibility
model: opus — period, time zones and query states that both views rely on
owns (create/modify):
  client/src/vendor/ui/{nav.ts,nav.test.tsx} [edit], client/src/components/app-shell/helpers.test.ts [edit]
  client/src/vendor/ui/charts/Donut.tsx [edit: optional `legend`, default true], client/src/vendor/ui/primitives/ErrorState.tsx [edit: optional `retryLabel`, default "Retry"]
  client/src/components/app-shell/AppShell.tsx, client/src/components/app-shell/hooks/useShellContext.ts [edit]
  client/src/components/app-shell/AppShell.test.tsx [new]
  client/src/lib/hooks/{core.ts,trace.ts,index.ts} [edit], client/src/lib/hooks/{agent-performance.ts,usePeriod.ts} [new]
  client/src/lib/{period.ts,period.test.ts} [new], client/src/lib/{format.ts,format.test.ts} [edit]
  client/src/components/agent-metrics/** [new]
  client/src/components/run-trace/** [new: the whole folder client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/ moved here, tests included]
  client/src/app/repos/[repoId]/pulls/[number]/_components/RunTraceDrawer/** [removed by the move]
  client/src/app/repos/[repoId]/pulls/[number]/page.tsx [edit: the import only]
  client/messages/en/agentMetrics.json [new], client/messages/en/runs.json [edit: three texts of `drawer`]
reads (do not edit): the spec, client/src/lib/{api.ts,providers.tsx,repo-context.tsx,navigation-guard.tsx}, client/src/vendor/ui/charts/{Sparkline,BarRow}.tsx,
  client/src/vendor/ui/primitives/{Button,EmptyState,Skeleton}.tsx, client/src/app/repos/[repoId]/pulls/[number]/_components/RunHistory/useWhenLabel.ts,
  demo-video/l08/design/src-e064d214.jsx (local file)
provides:
  PeriodChoice = { kind: "1d" } | { kind: "30d" } | { kind: "custom"; from: string; to: string }
  usePeriod() → { choice, setChoice }; periodSearch(choice) → string for links; formatMoment(iso); formatPeriod(period)
  useAgentPerformance(choice), useAgentStats(agentId, choice)
  components/agent-metrics: PeriodControl, MetricsView, StatCard, RunsCount, RunsLine, CostValue, CostParts, AcceptRate, RunStatusLabel, DonutList, SMALL_SAMPLE_MIN = 5
  components/run-trace: RunTraceDrawer; prop `findings` also takes null = unknown, section hidden
  formatDuration(ms | null); AppShell prop `syncPulls?: boolean`; usePulls(repoId, { enabled? })
consumes: the contracts of U1 (type-only imports: a runtime import from the barrel breaks `next dev`, client/INSIGHTS.md), both routes, GET /runs/:id/trace
skills: —
steps:
  1. nav.ts: a third group GLOBAL with "Agent Performance", icon BarChart, href /agent-performance, no shortcut. The active key and the palette string already exist.
  2. period.ts, pure: read and check the address, count calendar days, build the API query from local midnights with `new Date(y, m, d)`, so days of 23 and 25 hours work (D7).
     The check returns a reason code: empty, order, future, too long. An address that fails the check gives 30 days.
  3. Hooks: keys per choice, staleTime 0, refetchOnMount "always", no previous data as a placeholder. The queryFn passes its `signal` on with
     `apiFetch(path, { signal })`: otherwise a request still running when the view closes is reused when it opens again, with older data (AC-43).
  4. MetricsView: no data and loading → placeholders without numbers; no data and error → ErrorState with a translated Retry; data and error → the data plus a notice.
     Judge by `data` first: isError is also true after a failed refresh (client/INSIGHTS.md).
  5. PeriodControl: `tertiary` buttons with aria-pressed (ghost ignores `active`), Custom opens two date inputs and Apply; the reason is tied to the inputs with
     aria-describedby. Below it the shown start and end, from the answer and not from the choice.
  6. DonutList: the ring from items with a known value, no legend, and a list of all items next to it. RunsLine and the ring have their values as text for screen readers.
     Hidden text needs a positioned parent (client/INSIGHTS.md).
  7. Move the drawer and fix its relative imports and mocks. Add the two error texts and a translated Retry that calls refetch of useRunTrace; keep the text for a running run.
  8. syncPulls=false → usePulls is disabled: no load, no interval, no refresh on focus.
done when:
  U3.1 nav.test.tsx has the third group, and its item label equals `nav.agent-performance` in shell.json; activeKeyFor("/agent-performance") is "agent-performance" (AC-1).
  U3.2 period.test.ts: no period, unknown, reversed, future, 367 days, 2026-02-30 → 30 days; 366 days and today pass; from and to of the days when the clock changes
       give 23 and 25 hours. The test file sets the zone itself with `vi.stubEnv("TZ", "Europe/Berlin")` and first checks that it took effect, so it also passes on UTC in CI; choice → address → choice is the same (AC-4, AC-5).
  U3.3 Each invalid draft shows its own reason, Apply changes nothing and no request goes out; the shown period stays (AC-5).
  U3.4 MetricsView: loading has no digit in it; first error has Retry and nothing else; a failed second read keeps the data with the notice; switching to a period without
       data shows placeholders, not the old numbers; mounting again reads again (AC-35 to AC-37, AC-43).
       Both hooks: unmount while the first request is still running, change the answer, mount again → a second request goes out and only its data is shown.
  U3.5 AcceptRate: "78% · 7 of 9" without a mark, 4 decisions with "small sample", 5 without, 0 → "—" and "no decisions" (AC-11, AC-12).
       CostValue and CostParts: `~` only with an estimated part, $0.0000 for a free model, "—" for unknown, three parts and the explanation (AC-9, AC-13, AC-14).
  U3.6 AppShell with syncPulls=false sends no request to /repos/:id/pulls, also after 60 s on a fake clock; without the prop it does (AC-42).
  U3.7 The moved drawer tests pass; a 404 says the run has no saved trace, a 500 says it could not be loaded; Retry after a 404 shows the trace that exists by then; findings=null hides the section (AC-34).
  U3.8 DonutList shows an item without a value as "—" and gives it no segment (AC-26).
verify:
  cli typecheck && cli exec vitest run nav app-shell period format agent-metrics run-trace "[number]/page"
  cli test
```

```
U4 — Agent Performance page   agent: implementer-frontend   wave: 2
depends_on: U2, U3
covers: AC-1 (route), AC-12, AC-15 to AC-26, AC-35 to AC-39, AC-42, AC-45; Accessibility
model: sonnet — composes finished parts; the sort rules are fully given
owns (create/modify):
  client/src/app/agent-performance/page.tsx [new]
  client/src/app/agent-performance/_components/{AgentPerformanceView,SummaryCards,AgentTable,CostBreakdown}/** [new, tests included]
  client/messages/en/agentPerformance.json [edit: replace the unused old strings]
reads (do not edit): the spec, everything U3 provides, client/src/vendor/shared/contracts/productionize.ts, client/src/app/skills/page.tsx,
  demo-video/l08/design/src-e064d214.jsx (local file)
provides: the route /agent-performance
consumes: useAgentPerformance, usePeriod, periodSearch, components/agent-metrics, AppShell syncPulls
skills: —
steps:
  1. Thin page.tsx; AgentPerformanceView holds the query and the states, with `<AppShell syncPulls={false}>`.
  2. States in this order: MetricsView; has_finished_runs false → "No finished agent runs yet" with how to run a review; summary.runs 0 → "No runs in this period"; else the content.
  3. AgentTable/helpers.ts, pure: groups of AC-22 only for Accept rate and the same in both directions; "—" last; then runs from high to low, then name. "Deleted agents" is added after sorting.
     Runs 0 is a value, not "—".
  4. A real <table>: sort buttons in the headers with aria-sort, a chevron button with aria-expanded for rows with runs, also the deleted one. Name and View are links to
     /agents/<id>?tab=stats plus periodSearch(choice).
  5. CostBreakdown: by agent from the rows with runs plus deleted_agents, by model from cost_by_model, both with DonutList. Model items show provider and model.
done when:
  U4.1 Sort helper: first order, all three columns in both directions, equal values, "—" last, 4 and 5 decisions, deleted last in every case (AC-20 to AC-22).
  U4.2 Four cards from `summary`; Most-active shows runs and accept rate of that row, or "—" with only deleted agents (AC-15 to AC-17).
  U4.3 A disabled agent and one without runs have rows; the latter says "No runs in this period" with "—" (AC-18, AC-19).
  U4.4 Expanding shows up to 5 runs with start, status, duration and cost and sends no request; neither does sorting (AC-23, AC-42).
  U4.5 View and the name keep a custom period in the link; "Deleted agents" has no link (AC-20, AC-24).
  U4.6 Both cost lists hold all items; the sum of their raw values equals the total within 1e-9; "Deleted agents" and "Unknown model" appear (AC-25, AC-26).
  U4.7 The two empty states differ, and the period control works in both (AC-38, AC-39).
  U4.8 HTML in an agent or model name is shown as text; no visible string is hard-coded (AC-45).
verify:
  cli typecheck && cli exec vitest run agent-performance
  cli test
```

```
U5 — Stats tab   agent: implementer-frontend   wave: 2
depends_on: U2, U3
covers: AC-2, AC-12, AC-24 (target), AC-27 to AC-29, AC-31 to AC-37, AC-40 to AC-42, AC-45; Accessibility
model: sonnet — composes finished parts in an existing editor
owns (create/modify):
  client/src/app/agents/[id]/page.tsx [edit], client/src/app/agents/[id]/page.test.tsx [new]
  client/src/app/agents/[id]/_components/AgentEditor/{AgentEditor.tsx,constants.ts,AgentEditor.test.tsx} [edit]
  client/src/app/agents/[id]/_components/AgentEditor/_components/StatsTab/** [new, tests included]
  client/messages/en/agents.json [edit: new block `stats`]
reads (do not edit): the spec, everything U3 provides, client/src/vendor/shared/contracts/observability.ts, client/src/lib/hooks/reviews.ts, client/src/vendor/ui/charts/BarRow.tsx,
  AgentEditor/_components/ContextTab/ContextTab.tsx, demo-video/l08/design/src-6a6c14ab.jsx lines 60-115 (local file)
provides: /agents/:id?tab=stats
consumes: useAgentStats, usePeriod, components/agent-metrics, RunTraceDrawer, usePrReviews, AppShell syncPulls
skills: —
steps:
  1. Add `stats` to VALID_TABS and TABS; the label exists. Render StatsTab with key={agent.id}, and ConfigTab only for tab === "config" (today it renders for every
     tab except Skills and Context). Both AppShell branches of page.tsx get syncPulls={tab !== "stats"}. The full-screen error shows only when there is no agent data:
     today a failed background refresh of the agent also replaces the loaded editor.
  2. Links to another agent in page.tsx keep the current query and set `tab` (D15).
  3. StatsTab: PeriodControl, MetricsView, then runs 0 → "No runs in this period", else the content.
  4. SeverityChart: one stacked bar of plain elements per interval in --crit, --warn and --sugg, a legend, an empty place for an empty interval, and the same numbers in a hidden table.
     Categories: DonutList with counts. SkillsCard: BarRow with the share and "N of M runs have this data".
  5. RunHistoryTable: 20 rows, "Show more" adds 20 from the loaded list; a new period starts at 20 again. Tokens are the sum in and out as a plain number.
  6. View trace opens the drawer on the same page. Findings come from usePrReviews(pr_id) by run_id; null while loading, after an error or without a PR.
done when:
  U5.1 ?tab=stats opens the tab; the other tabs work as before; the frame loads no pull requests on this tab only, also in the error branch (AC-2, AC-42).
       With tab=stats neither Config, Skills nor Context is rendered. A failed refresh of the agent keeps the Stats data on screen (AC-37).
  U5.2 Four cards with the parts of AC-14 (AC-27).
  U5.3 One bar per interval with the right three numbers as text; the category list shows the exact count of each category; an empty interval keeps its place; no findings → "No findings in this period" in both cards and no chart (AC-28, AC-29, AC-41).
  U5.4 Skills in the given order with shares; no record → the text about new runs (AC-31).
  U5.5 45 runs: 20, 40, 45 rows, then no button, and no further request (AC-32, AC-42). Failed and cancelled runs show "—" for tokens, a run without a PR "—" for the PR (AC-33).
  U5.6 View trace opens the drawer with this run's findings; a run without a trace says so (AC-34).
  U5.7 No runs: the message and a working period control (AC-40). Clicking another agent keeps the period (D15).
  U5.8 HTML in skill names and categories is shown as text; no visible string is hard-coded (AC-45).
verify:
  cli typecheck && cli exec vitest run StatsTab AgentEditor "agents/[id]"
  cli test
```

```
U6 — e2e flow   agent: main   wave: 2
depends_on: U3 (menu), U4 (page)
covers: AC-1, AC-38
model: — (main session)
owns (create/modify): e2e/specs/09-agent-performance.flow.json [new]
reads (do not edit): e2e/specs/08-project-context.flow.json, e2e/AGENTS.md
provides / consumes: the menu link and the empty state of U4
skills: —
steps:
  1. Copy the shape of flow 08: open the root, wait for /pulls, click the link "Agent Performance", wait for /agent-performance and for "No finished agent runs yet".
  2. Write it after U4 reports DONE, with U4's exact text.
done when: U6.1 the flow is valid JSON with the keys of flow 08; U6.2 it passes in the workflow "e2e web".
verify: CI only: the flow. Local check of the same behaviour: U4.7 and L1.
```

```
U7 — Documentation   agent: doc-writer   wave: 3
depends_on: PASS of plan-verifier
covers: — documentation of finished behaviour
model: sonnet — short additions to existing pages
owns (create/modify): README.md, TESTING.md, server/README.md, client/README.md, e2e/README.md [edit]
reads (do not edit): the spec, this plan, the changed code
provides / consumes: —
skills: —
steps: both routes and the counting rules in server/README.md "API map"; the route, the tab, the shared components and `syncPulls` in client/README.md; the new tests in TESTING.md;
  flow 09 in e2e/README.md; one bullet and the M8 row in README.md (only the dashboard part of M8 is done).
done when: U7.1 every route, function and file named exists; U7.2 the known limits are written down: failed runs have no cost, old runs have no skills, no CI runs yet.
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
| 0 | U1 `implementer-backend` | contract, column and repository change come before everything |
| 1 | U2 `implementer-backend` · U3 `implementer-frontend` | both need only U1's contract; no shared files |
| 2 | U4 `implementer-frontend` · U5 `implementer-frontend`, then U6 `main` | two views with separate files on the parts of U3; the flow needs U4's text |
| 3 | U7 `doc-writer` | only after `plan-verifier` says `PASS` |

- **Before wave 0:** a new branch for this feature only. Never commit `server/src/adapters/git/simple-git.ts` (local patch) or `specs/SPEC-05-*`.
- **Migration of the dev database.** Once U1 changes the schema, an API running from this checkout fails on queries that read whole `agent_runs` rows, such as the run history of a PR, until `srv db:migrate` is run. The change only adds a nullable column. The main session confirmed on 2026-12-26 that this migration is authorised; it runs it right after U1.
- After each wave the main session runs `srv typecheck`, `cli typecheck`, `cli test` and the sync check.
- **Reviews start after wave 2** (U4, U5 and U6): `architecture-reviewer` with `model: opus` (new module, new queries) together with the bug review → fixes → live check → `plan-verifier` → U7. There are no `test-writer-*` units.
- The feature ships as its own pull request. `e2e web`, `client`, `server-unit` and `server-integration` run there, because `client/**`, `server/**` and `e2e/**` change.

**Live check procedure.** Use the stack that already runs on :3000/:3001 from this checkout; do not restart it. If nothing runs, the main session may start it with `scripts/dev.sh --no-seed`. L4 and L5 make one or two cheap paid model calls.

| # | Steps | Expected | AC |
|---|---|---|---|
| L1 | Click Agent Performance in the menu, look at the network list for 70 s, reload | active item; one completed `GET /agents/performance` per opening (React StrictMode in dev may add a cancelled one); no `/repos/:id/pulls`, no POST | 1, 4, 42, 43 |
| L2 | Call both routes with the same `from` and `to` for one agent; add up the rows and models | equal values for the agent; sums equal the total | 6, 7, 9, 25, 26 |
| L3 | Choose 1 day, 30 days, a custom range; try a reversed range, a future day and an empty date; press View | right boundaries in local time; each reason next to the dates, no request; Stats opens with the same period | 3, 4, 5, 24 |
| L4 | Give a temporary agent a skill, run it on PR #482, accept one finding, open its Stats, then View trace | the skill is listed with "N of M"; "small sample"; the drawer shows the trace and this run's findings | 12, 27, 30, 31, 32, 34, 43 |
| L5 | Delete the temporary agent, open the dashboard | its run and cost are in "Deleted agents", the total is unchanged; the row is last and has no View | 20 |
| L6 | Sort by each column in both directions, expand rows, "Show more" if there are over 20 runs | the order of AC-21 and AC-22; no request | 21, 22, 23, 32 |
| L7 | Keyboard only on both views | period, sorting, expanding, View and View trace work with visible focus | Accessibility |
| L8 | Both views in light and dark, wide and at about 1000 px, scrolled to the end | nothing overlaps; `document.documentElement.scrollHeight === innerHeight` | 15, 27, 28, 29 |

### Test plan
- **Server unit:** `agent-performance-domain.test.ts` [new]; `agent-skills`, `run-executor-context`, `run-executor-intent` and `contracts` tests changed.
- **Server integration:** `agent-performance.it.test.ts` [new]; `reviews.it.test.ts` extended.
- **Client (RTL and pure):** new tests for `period`, `agent-metrics`, `AppShell`, `AgentPerformanceView`, `AgentTable` helpers, `StatsTab` and the agent page; `nav`, `app-shell/helpers`, `format`, `AgentEditor` and the moved drawer tests changed.
- **e2e:** flow 09 [new]. Flows 01 to 08 are not affected: none looks for a menu section or a text that the new item repeats, and flow 08 finds its link by the name "Project Context".
- **Seed:** unchanged. It has no `agent_runs`, which is why flow 09 can rely on the empty state.
- **Final full check:** `srv typecheck`; `itenv srv test`; `onion`; `cli typecheck`; `cli test`; `bash "$ROOT/scripts/check-shared-sync.sh"`; in `mcp/`: `"$NODE_BIN/npm" run typecheck` and `"$NODE_BIN/npm" test`. CI only: `next build` of the client.
- **Invariants:** no change in `reviewer-core/`, `mcp/`, `server/src/adapters/`, `server/src/platform/` or `server/src/db/seed*.ts`.

### Cross-model review
Codex CLI 0.180.0, model `gpt-6.3-astra`, read-only and static, 2026-12-26. Verdict: "ready after fixes", 9 findings, 2 blockers. The planner checked each one in the code. No finding needs a spec change, and none is open.

| # | Severity | Problem | Result | Evidence and reason | Settled in |
|---|---|---|---|---|---|
| X1 | blocker | A queued run that was cancelled could still get a skill record | partly | True: `cancelRun` marks the row at once, and the first cancellation check is inside `reviewPullRequest`, after the skills are read (`run-executor.ts:233,279`). The check before reading is added. The conditional write is not: a run cancelled between reading and saving has read its skills, so AC-30 wants the record | D3, U1 step 4, U1.4 |
| X2 | blocker | The PR join is not limited to the workspace | accepted | The foreign key checks only the PR id (`schema/runs.ts:14`) | U2 step 2, U2.8 |
| X3 | should-fix | Opening a view again can reuse a request that is still running | accepted | Confirmed in the installed query-core 5.101.0: without a used `signal`, unmounting leaves the request running and the next mount gets the same promise. `apiFetch` already takes a signal, so `api.ts` does not change | U3 step 3, U3.4 |
| X4 | should-fix | A failed refresh of the agent replaces the whole editor, Stats included | accepted | `agents/[id]/page.tsx:77` tests `isError` before the data | U5 step 1, U5.1 |
| X5 | should-fix | Config would render together with Stats | accepted | `AgentEditor.tsx:38` shows Config for every tab except two | U5 step 1, U5.1 |
| X6 | should-fix | A finished run can have no trace for a moment | accepted, with Retry | `run-executor.ts:313` marks the run done, `:372` saves the trace; after a cancellation the gap can last until the executor stops. An automatic retry with a limit could still end too early | D13, U3 step 7, U3.7 |
| X7 | should-fix | No exact check of category counts and inner interval boundaries | accepted | The listed checks did not require them | U2.3, U2.8, U5.3 |
| X8 | should-fix | The clock-change test depends on a time zone nobody sets | accepted | Neither `client/vitest.config.ts` nor `client.yml` sets one. The test file sets it itself | U3.2 |
| X9 | minor | Menu labels do not come from the translations | rejected | AC-45 is about the labels of the two views. The menu is a vendored part that takes the labels of all its items from `nav.ts`; changing one item would make it the exception. A test keeps the label equal to `shell.json` | U3.1 |

### Coverage

| AC | Units | How it is verified |
|---|---|---|
| AC-1 | U3, U4, U6 | U3.1; live check: L1; CI only: flow 09 |
| AC-2 | U5 | U5.1 |
| AC-3 | U3 | U3.3; live check: L3 → boundaries in local time |
| AC-4 | U3 | U3.2; live check: L1, L3 → a reload keeps the period |
| AC-5 | U2, U3 | U2.8, U3.2, U3.3; live check: L3 → a reason, no request |
| AC-6 | U1, U2 | U1.1, U2.8; live check: L2 → equal values |
| AC-7 | U2 | code check of D2 in `repository.ts`; U2.8 |
| AC-8 | U2, U3 | U2.8; `RunsCount` test in U3 |
| AC-9 | U2, U3 | U2.1, U3.5 |
| AC-10 | U2 | U2.2 |
| AC-11 | U2, U3 | U2.2, U3.5 |
| AC-12 | U3, U4, U5 | U3.5, U4.1; live check: L4 → the mark is shown |
| AC-13 | U3 | U3.5 |
| AC-14 | U2, U3 | U2.1, U3.5 |
| AC-15 | U2, U4 | U2.3, U4.2 |
| AC-16 | U2, U4 | U2.2, U4.2 |
| AC-17 | U2, U4 | U2.4, U4.2 |
| AC-18 | U2, U4 | U2.5, U4.3 |
| AC-19 | U2, U4 | U2.5, U4.3 |
| AC-20 | U2, U4 | U2.5, U4.1, U4.5; live check: L5 → one last row |
| AC-21 | U4 | U4.1; live check: L6 |
| AC-22 | U4 | U4.1; live check: L6 |
| AC-23 | U2, U4 | U2.5, U4.4 |
| AC-24 | U4, U5 | U4.5; live check: L3 → the same period |
| AC-25 | U2, U4 | U2.6, U4.6; live check: L2 |
| AC-26 | U2, U3, U4 | U2.6, U3.8, U4.6 |
| AC-27 | U5 | U5.2 |
| AC-28 | U2, U5 | U2.3, U2.8, U5.3 |
| AC-29 | U2, U5 | U2.8, U5.3 |
| AC-30 | U1 | U1.3, U1.4, U1.6; live check: L4 |
| AC-31 | U2, U5 | U2.7, U5.4; live check: L4 |
| AC-32 | U2, U5 | U5.5 |
| AC-33 | U2, U5 | U2.8, U5.5 |
| AC-34 | U3, U5 | U3.7, U5.6; live check: L4 |
| AC-35 | U3 | U3.4 |
| AC-36 | U3 | U3.4 |
| AC-37 | U3, U5 | U3.4, U5.1 |
| AC-38 | U2, U4, U6 | U4.7; CI only: flow 09 |
| AC-39 | U2, U4 | U4.7 |
| AC-40 | U5 | U5.7 |
| AC-41 | U5 | U5.3 |
| AC-42 | U2, U3, U4, U5 | U2.8, U3.6, U4.4, U5.1, U5.5; live check: L1 → no other requests |
| AC-43 | U2, U3 | U2.8, U3.4; live check: L4 |
| AC-44 | U2 | U2.8 |
| AC-45 | U3, U4, U5 | U4.8, U5.8; code check of U3's components |

Non-functional: LLM cost → U1.5, U2.8. Performance → U2.9. Security → U2.8. Accessibility → U3 to U5 tests, L7. Compatibility → U1.1, U1.6.

### Risks & mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| The running dev API gets the new schema before the migration | errors in the run history of a PR | migration step in "Execution order" |
| Moving 25 files of the trace drawer | broken imports or mocks | one unit owns the move; its tests move too; `cli test` after it |
| The menu badge is missing after opening one of the views directly | looks like "no PRs to review" | accepted for AC-42 (Q1); written in the docs |
| All runs of an agent in one answer | slow page with very many runs | measured in U2.9 before the UI is built on it |
| Installed packages are older than the lockfiles | code passes here and fails in CI, or the reverse | only API already used in the repo; CI is the final check |
| Rounded amounts do not add up on the screen | looks like an error | the spec accepts it (Edge cases); raw values are compared |

### Open questions
- U2.9 is above its limits → the main session decides between an index (a second generated migration, U1's files) and paging.
- L4 and L5 leave data in the dev database → the main session may delete only the temporary agent and the run it created itself, nothing else.

### Sources read
- **Reused from report:** `demo-video/l08/research/spec06-questions.md`, section "Що вже є в коді"; its claims were checked in the code.
- **Rules:** `AGENTS.md`, `AGENTS.local.md`, `server/AGENTS.md`, `client/AGENTS.md`, `e2e/AGENTS.md`, `server/INSIGHTS.md`, `client/INSIGHTS.md`, `TESTING.md`, `specs/README.md`, `.agents/agents/doc-writer.md`, `.agents/skills/pr-self-review/routing.json`; the skills onion-architecture and frontend-architecture.
- **Spec and design:** SPEC-06; `src-e064d214.jsx`; `src-6a6c14ab.jsx` lines 75-149; `hw8-bonus.txt` (keyword search only); SPEC-03 plan lines 118-407 (format and commands).
- **Server:** `vendor/shared/{index.ts,contracts/{observability,productionize,trace}.ts}`, `db/{client.ts,schema/{runs,reviews,agents}.ts}`, `modules/index.ts`, `modules/_shared/*`, `modules/agents/{routes,service,repository,helpers}.ts`, `modules/reviews/{routes,service,repository,run-executor,helpers}.ts`, `modules/reviews/repository/run.repo.ts`, `modules/smart-diff/{routes,service,repository}.ts`, `modules/pulls/routes.ts` lines 24-98, `package.json`; by search only: `app.ts`, `db/seed.ts`, migrations, `modules/reviews/{findings.ts,repository/review.repo.ts}`, `contracts/findings.ts`, `README.md`.
- **Server tests:** `agent-skills`, `reviews.it`, `workspace-scoping.it`, `smart-diff-routes`, `helpers/pg.ts`; in part: `run-executor-context`, `run-executor-intent`, `contracts`.
- **Client:** `vendor/ui/{nav.ts,nav.test.tsx,charts/*,primitives/{ErrorState,EmptyState}.tsx,shell/{Sidebar,NavItem}.tsx}`, `components/app-shell/{AppShell.tsx,helpers.ts,hooks/{useShellContext,useShellCommands}.ts}`, `lib/{api,format}.ts`, `lib/{providers,repo-context}.tsx`, `lib/hooks/{core,agents,reviews,trace}.ts`, `i18n/request.ts`, `app/agents/[id]/{page.tsx,helpers.ts}`, `AgentEditor/{AgentEditor.tsx,constants.ts,AgentEditor.test.tsx}`, `pulls/[number]/page.tsx`, `RunHistory/{RunHistory.tsx,useWhenLabel.ts}`, `RunTraceDrawer/{RunTraceDrawer.tsx,RunTraceDrawer.test.tsx,helpers.ts}` with `TraceBody.tsx` and `FindingsSection.tsx`, `messages/en/{shell,agentPerformance,agents,runs}.json`, `README.md`; by search only: `icons.tsx`, `Showcase.tsx`, other tests.
- **e2e and CI:** `e2e/specs/{03,08}*.flow.json` (the others by search), `e2e/README.md` (by search), `.github/workflows/e2e-web.yml`.
- **For the cross-model review:** `server/src/platform/sse.ts` and `server/src/db/schema/pulls.ts` (by search), `client/vitest.config.ts`, `client/next.config.mjs` and `.github/workflows/client.yml` (by search), the installed `@tanstack/query-core` 5.101.0 `query.ts` (by search).
- **Web:** none.
