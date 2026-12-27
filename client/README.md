# `@devdigest/web` — the studio (Next.js 15)

The DevDigest UI: import repos, browse pull requests, run and read AI reviews,
and author agents. App Router + React Server/Client components, data via
**TanStack Query** hooks over the Fastify API. (This is the starter surface;
later milestones add more screens, such as Memory.)

- **Stack:** Next.js 15 (App Router), React 19, TanStack Query, `next-intl`
  (messages in `messages/<locale>/*.json`), `recharts`, `mermaid`,
  `react-markdown`. UI primitives are vendored under `src/vendor/ui`
  (`@devdigest/ui`) and shared Zod contracts under `src/vendor/shared`
  (`@devdigest/shared`).
- **API base:** `NEXT_PUBLIC_API_BASE` (default `http://localhost:3001`), used by
  `src/lib/api.ts`. Every data hook lives in `src/lib/hooks/*`.
- **Run:** `pnpm dev` (`:3000`). **Test:** `pnpm test` (vitest + jsdom, fetch
  mocked — no API needed). **Typecheck:** `pnpm typecheck`.

## UI route map

Routes (`src/app/**/page.tsx`) and the API surface each leans on (via
`src/lib/hooks/*` → `src/lib/api.ts`):

```mermaid
flowchart TD
  ROOT["/"] -->|"useRepos → GET /repos"| PULLS["/repos/:repoId/pulls<br/>PR list"]
  ONB["/onboarding<br/>add repo"] -->|"POST /repos"| API[("Fastify API")]
  PULLS --> PR["/pulls/:number<br/>review detail<br/>(overview · diff · findings)"]

  AGENTS["/agents"] --> AGENT["/agents/:id<br/>editor (config · skills · context · evals · stats · ci)"]
  EVAL["/eval<br/>Eval Dashboard"] -->|"GET /eval/dashboard · POST /eval/runs"| API
  EVAL -->|"agent row"| EVALA["/eval/:agentId<br/>trend · runs · compare"]
  EVALA -->|"GET /agents/:id/evals · POST /agents/:id/eval-runs<br/>GET /eval-runs/:id · /eval-runs/compare"| API
  AGENT -->|"evals tab: GET /agents/:id/evals<br/>POST · PUT · DELETE eval cases"| API
  CIRUNS["/ci-runs<br/>CI Runs"] -->|"GET /ci-runs"| API
  AGENT -->|"ci tab: GET /ci-runs?agent_id= · GET /agents/:id/ci-export · /ci-secret<br/>POST /agents/:id/export-ci"| API
  PERF["/agent-performance<br/>all agents"] -->|"GET /agents/performance"| API
  PERF -->|"View: ?tab=stats"| AGENT
  AGENT -->|"stats tab: GET /agents/:id/stats<br/>View trace: GET /runs/:id/trace · /pulls/:id/reviews"| API
  TOUR["/repos/:repoId/onboarding<br/>Onboarding Tour"] -->|"GET · POST /repos/:id/onboarding"| API
  CTX["/repos/:repoId/context<br/>Project Context"] -->|"GET /repos/:id/context · /context/document<br/>POST /repos/:id/context/refresh"| API
  AGENT -->|"context tab: GET · PUT /agents/:id/documents"| API
  SETTINGS["/settings/:section<br/>API keys · models"]

  PULLS -->|"GET /repos/:id/pulls · /repos/:id/index-state"| API
  PR -->|"GET /pulls/:id · /reviews · /pulls/:id/comments<br/>POST /pulls/:id/review · /findings/:id/(accept|dismiss)"| API
  PR -->|"Files changed: GET /pulls/:id/smart-diff · /pulls/:id/reviews"| API
  PR -->|"Overview PR Brief: GET · POST /pulls/:id/brief"| API
  PR -->|"Overview IntentCard: GET /pulls/:id/intent<br/>POST /pulls/:id/intent/regenerate"| API
  PR -->|"Overview BlastCard: GET /pulls/:id/blast · /pulls/:id/history<br/>Rebuild: GET /repos/:id/index-state · POST /repos/:id/resync"| API
  AGENTS -->|"/agents · /agents/:id"| API
  MULTI["/repos/:repoId/multi-agent<br/>menu address"] -->|"GET /repos/:id/multi-agent-runs/latest"| API
  MULTI -->|"no run yet"| CONF["…/multi-agent/configure<br/>PR and agents"]
  MULTI -->|"latest run"| RUN["…/multi-agent/:runId<br/>columns · tabs"]
  CONF -->|"GET /agents/run-estimates<br/>POST /pulls/:id/review"| API
  RUN -->|"GET /multi-agent-runs/:id"| API
  PR -->|"GET /pulls/:id/multi-agent-runs/latest"| API
  SETTINGS -->|"/settings · /providers"| API
```

The PR detail **Overview** tab renders the M3 Intent card
(`OverviewTab/_components/IntentCard/`) via `useIntent` / `useRegenerateIntent`
(`src/lib/hooks/intent.ts`, keys `intentKeys`). Both routes answer 200 with
`PrIntentResponse`; a missing model key or a failed compute comes back in
`error` and the card renders it (unavailable, stale banner). The page
invalidates `intentKeys.detail(prId)` when a review batch finishes, and the run
trace drawer shows a "PR intent — derived (dynamic)" prompt block when
`prompt_assembly.intent` is set. Server side:
[`../server/src/modules/intent/README.md`](../server/src/modules/intent/README.md).

Next to it, the **Blast radius** card (`OverviewTab/_components/BlastCard/`) shows totals, then
changed symbols with their callers, endpoints and crons as a tree or a graph. `useBlastRadius`
(`src/lib/hooks/blast.ts`, keys `blastKeys`) waits until the PR detail has finished fetching,
because that request rewrites the stored files. A caller links to GitHub at the indexed commit
(plain text if unknown). The tree opens 8 symbols (first 3 expanded, 5 callers each, "show more"
adds 20); the graph draws the top 3 symbols with 6 callers each, or one selected symbol with all
returned callers. No files, no index, no symbols and no callers each have their own text; an
incomplete index adds a badge and reason above the data. "Rebuild index" (hidden without a local
clone, and for `flag_off` / `repo_too_large`) posts a resync, polls until the index row's
`updatedAt` changes (up to 150 s) and refetches every map. "Prior PRs touching these files" at the bottom (`PriorPulls`, `usePrHistory`)
loads from GitHub by its own request, so the map does not wait for it. Server side:
[`../server/src/modules/blast/README.md`](../server/src/modules/blast/README.md).

**PR Brief** (SPEC-03). `BriefCard` sits on top of Overview, `BriefRisks` under the Intent card
(which then hides its own risk areas, also while the brief loads) and `ReviewFocus` above the
description. `useBrief` / `useGenerateBrief` (`src/lib/hooks/brief.ts`, keys `briefKeys`) read the
saved brief and generate only on a button press; the running state and the failure reason survive a
tab switch, not a reload. Generate is disabled while the intent loads or regenerates and while the PR
detail is read. The verdict banner shows the newest review's numbers with the brief's summary, and
model texts are plain text. Strings: `messages/en/brief.json`. Server side:
[`../server/src/modules/brief/README.md`](../server/src/modules/brief/README.md).

**A new head commit on the open page.** The polled PR list stores a new head but no files, so
`useFilesOfStoredHead` (`src/lib/hooks/pull-files.ts`) reads `GET /pulls/:id` again, once per head;
`useBrief` re-reads the brief, and `useGroupsFollowFiles` re-reads the Smart Diff groups after each
read of the detail. None of this starts a generation.

**Target in the address.** `?tab=diff&file=<path>&line=<n>` (`diffTargetHref` / `readDiffTarget` in
`pulls/[number]/helpers.ts`) opens Files changed at a file: its group and card are expanded, the card
is outlined, scrolled to and focused. A file that is not in the diff, or a line that is not in the
patch, gets a note instead. A reload keeps the target; switching tabs by hand drops it.

The **Files changed** tab (`DiffTab/`, M3 Smart Diff) defaults to **Smart order**:
`useSmartDiff` (`src/lib/hooks/smart-diff.ts`, keys `smartDiffKeys`) gives the groups
(core, tests, wiring, docs, boilerplate) and per-file finding lines; `DiffTab/helpers.ts`
joins them with `pr.files` (patches) and `usePrReviews` (finding records). Each group is a
collapsible `SmartDiffGroup` with a sticky header (`● N` = files with findings, file
count, and a ⇕ button that expands / collapses every file card of the group at once,
passed down as an `OpenAllSignal`); docs and boilerplate start collapsed. **Original order** is the flat `pr.files`
list (also the fallback with a Retry when the smart-diff request fails); it gets the same ⇕
expand / collapse-all button (`AllFilesToggle`, shared with the group headers) next to the
order toggle. Findings render
under their diff line (`FindingComment`: severity bar and `blocker` / `warning` /
`suggestion` label, accept/dismiss); findings whose line is not in the patch go to a
"Findings outside the visible diff" block (`UnanchoredFindings`); the header of a file
with findings shows a summary even when the card is collapsed: a dot in the top
severity's colour, that severity's icon and the finding count. Two separate toggles show/hide GitHub comment threads ("Hide comments (N)") and finding
comments + the not-in-patch block ("Hide findings (N)"); each appears only when there is
something to hide, and the bar, label and dot always stay. `smartDiffKeys.detail(prId)` is invalidated with the reviews on run done,
accept/dismiss and run/review deletion (`hooks/reviews.ts`, `page.tsx`). Server side:
[`../server/src/modules/smart-diff/README.md`](../server/src/modules/smart-diff/README.md).

**Project context** (SPEC-01). The WORKSPACE menu entry opens `/repos/:repoId/context`, a
read-only list of the repository's documents with a rendered view and "Used by N agents". The
agent editor and the skill editor each have a **Context** tab, both built on
`src/components/project-context/ContextDocumentsPanel`: tick to attach, drag or arrow keys to
reorder, saved at once (`/agents/:id/documents`, `/skills/:id/documents`) for the active
repository. The page and both tabs show the listed commit and a Refresh button. Hooks:
`src/lib/hooks/project-context.ts` (keys `contextKeys`). The run trace's "Specs read" shows
token sizes, cuts and skipped documents. Server side:
[`../server/src/modules/project-context/README.md`](../server/src/modules/project-context/README.md).

**Onboarding tour** (SPEC-02). The WORKSPACE menu entry opens `/repos/:repoId/onboarding`
(`/onboarding` is another screen, "Add a repository"). `OnboardingView` holds the states and
banners, `TourSections` the five cards. `useOnboarding` (`src/lib/hooks/onboarding.ts`) polls every
3 s while a generation runs, every 10 s otherwise and 60 s after a failed read, so every open tab
follows a generation started in another one. Model and repository texts are plain text, never the
shared `Markdown`, which would make links and images of them. Server side:
[`../server/README.md`](../server/README.md) ("API map").

**Agent performance** (SPEC-06). The GLOBAL menu entry opens `/agent-performance`
(`AgentPerformanceView`: four cards, a sortable table of agents, cost by agent and by model); an
agent's **Stats** tab is `/agents/:id?tab=stats` (`StatsTab`). Both keep the period in the address
(`period=1d`, `period=30d`, or `period=custom&from=YYYY-MM-DD&to=YYYY-MM-DD`; anything else is
30 days) through `usePeriod` (`src/lib/hooks/usePeriod.ts`, rules in `src/lib/period.ts`), and read
again on every opening through `useAgentPerformance` / `useAgentStats`
(`src/lib/hooks/agent-performance.ts`). Shared parts live in `src/components/agent-metrics`; the
trace drawer, used here and on the PR page, is `src/components/run-trace`. Strings:
`messages/en/agentPerformance.json`, `agentMetrics.json` and the `stats` block of `agents.json`.
Server side: [`../server/README.md`](../server/README.md) ("API map", with the counting rules and
known limits).

Both views only read, so they pass `syncPulls={false}` to `AppShell`: the frame does not load
`/repos/:id/pulls` there (that route calls GitHub and writes). **Known limit:** the pull-request
badge in the menu is not refreshed on these two views; it shows the last loaded number, or none
when the view is opened directly.

**Multi-agent review** (SPEC-08). The GLOBAL menu entry opens `/repos/:repoId/multi-agent`, which
moves on to the latest run or to `…/multi-agent/configure` (`?pr=<id>&agents=<id,id>` sets the first
choice). `…/multi-agent/:runId` shows the results as columns or tabs (`?view=tabs&agent=<run id>`),
with the agreement block below, and reads again every 2 s while an agent runs (`useMultiAgentRun`,
`src/lib/hooks/multi-agent.ts`). Configure and the PR page's **Run Review** list share the agent
choice and launch in `src/components/agent-picker`. `FindingCard`, used by the PR page and the
results, lives in `src/components/findings`. Strings: the `runReview` and `configureRun` blocks of
`messages/en/prReview.json`, and `runs.json`. Server side:
[`../server/README.md`](../server/README.md) ("API map", with the grouping rule and known limits).

**Export to CI** (SPEC-09). The agent's **CI** tab (`/agents/:id?tab=ci`, `CiTab`) lists the
installations, holds **Fail CI on** (saved at once) and the agent's CI runs, and opens
`ExportWizard` (Target → Preview → Configure → Install). The GLOBAL menu entry **CI Runs** opens
`/ci-runs` (`CiRunsView`). Both read `useCiRuns` (`src/lib/hooks/ci-runs.ts`, again every 60 s while
visible; **Refresh** on the page asks the server to read GitHub at once) and share
`src/components/ci-runs`. Wizard hooks: `src/lib/hooks/ci-export.ts`. Strings: `messages/en/ci.json`
and `ciExport.json`. Setup of the target repository: [`../docs/export-to-ci.md`](../docs/export-to-ci.md).

**Evals** (SPEC-11). The SKILLS LAB menu entry **Eval Dashboard** opens `/eval`
(`EvalDashboardView`: a row per agent, the newest runs of all agents, **Run all agents**).
`/eval/:agentId` (`AgentEvalView`) keeps a period as Agent performance does and shows metric cards,
a regression banner, the trend chart and the runs. The agent's **Evals** tab
(`/agents/:id?tab=evals`, `EvalsTab`) has the latest numbers, the cases, **Run all evals** and the
history of all runs. A full run asks for 1, 3 or 5 trials per case (3 at first) and shows the
estimated cost. Pages with a running run read again every 2 s.

A decided finding, on the PR page or in the Tabs view of a multi-agent run, has **Turn into eval
case** (**In eval set** once it has one). Both that and **New eval case** open `EvalCaseDialog`
(`src/components/eval-case`); nothing is saved before Save or **Run case**. Comparing two runs
offers **Make vN current**, which does not change skills. Shared parts are in
`src/components/eval-runs`; hooks in `src/lib/hooks/eval-runs.ts` and `eval-cases.ts`; strings in
`messages/en/eval.json`, `evalRuns.json`, `evalCase.json` and `agents.json`. Server side, with the
run states and scoring: [`../server/README.md`](../server/README.md#evals-of-reviewer-agents-spec-11).

Cross-cutting chrome lives in `src/components/app-shell` (nav, breadcrumbs,
`g`-then-key shortcuts). Pages are thin; feature logic sits in colocated
`_components/<Name>/` folders, each with its own `*.test.tsx`.

## Testing

Component/interaction tests (`*.test.tsx`) run under vitest + jsdom with `fetch`
mocked, so they need neither the API nor a browser. The real browser journeys
(client + API + seeded DB) are covered by the deterministic agent-browser suite
in [`../e2e`](../e2e/README.md) and the `e2e-web.yml` workflow. See
[`../TESTING.md`](../TESTING.md).
