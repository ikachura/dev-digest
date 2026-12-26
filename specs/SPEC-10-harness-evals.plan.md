# Plan: Harness evals | Spec: SPEC-10 | Mode: single-thread
File: specs/SPEC-10-harness-evals.plan.md

## Summary
Keep the course engine and change only what the criteria need: a three-state run result, named code checks next to judge practices, versions in every record, and one pure CI retry policy. `evals.yml` and the push hook are thin shells around small tested modules. Paid series start only after the engine and the checks were reviewed, because any later fix of a check makes a finished series invalid. What and why: [SPEC-10](SPEC-10-harness-evals.md).

## Basis
`specs/SPEC-10-harness-evals.md`, `Status: approved` (2026-12-27, by the main session under the user's delegation). Spec check: no blocking contradiction. Readings where two were possible are listed under "Decisions taken by the planner".

`single-thread` fits: the units wait for each other through the engine, and series forbid parallel edits of the files under test.

## Decisions

### Technical
| ID | Decision | Origin |
|---|---|---|
| D1 | A run ends as `pass`, `fail` or `no_result` (with `reason`). It replaces `isError` and `outcome`. Today an OpenRouter error text goes to the judge as an answer (`evals/src/runtime/run-openrouter.ts:56`), and an API error of the SDK arrives as `subtype: "success"` with `is_error: true`. | *from spec* AC-9, *from code* |
| D2 | `no_result` means one of: `is_error` or an error subtype other than `error_max_turns`; an SDK exception; a time-out; HTTP 200 without choices, or with an error or empty answer; a judge without exactly one valid verdict per practice after its retry. `error_max_turns` is a normal result, also with no text. | *from spec* Terms, AC-9 |
| D3 | `CodeCheck = { name, test: string \| RegExp \| (answer) => boolean }`. Checks and judge verdicts share the array `practices[]` of a record, with a new field `by: "code" \| "judge"`. So repeat, delta and benchmark show rows for checks without a second table. | *from spec* AC-7, AC-8 |
| D4 | Delete the case kinds `grounding` and `contrast`, the flag `indicative`, and `pattern-match.ts`. No case uses the first two, and the grounding gate skips the judge, which AC-7 forbids. | *from code* `evals/src/dsl/case.ts:101` |
| D5 | The judge answers with practice numbers; the code puts our practice text back. Today a judge that rewords a practice starts a new statistics row. | *from code* `evals/src/scoring/llm-judge.ts:33` |
| D6 | Checks of test files parse the code with `typescript`, already a dev dependency of `evals/`. Comments, strings and nested calls are then handled correctly. | *assumption* |
| D7 | Workflow expectations (subagent, file, skill) become `by: "code"` rows. A file counts only if its path relative to the repo root equals the expected one, also for the early stop. Today a missed dispatch is saved as `outcome: true` (`evals/src/records/record.ts:49`). | *from code* |
| D8 | Every series passes `EVAL_SERIES=<uuid>` to its child runs, and records are selected by it. Today they are selected by line number, so two series in the background would mix. | *from code* `evals/src/repeat.ts:95` |
| D9 | `artifact_version` is a hash of the exact text given to the model, `none` for `baseline`. For an agent it covers the whole file, because the frontmatter decides the tools. For workflow it covers `AGENTS.md`, `CLAUDE.md`, `.claude/settings.json`, agents, all `SKILL.md` and the files the cases expect to be read. It is read before the run and again when the record is written; a difference counts as a change during the series. `case_version` is a hash of prompt, checks, practices, threshold, turns and all non-test files of `src/scoring/`; `blocking` is not part of it. | *from spec* AC-10 |
| D10 | Sandbox: `tools` = exactly the allowed tools, `dontAsk`, `disallowedTools`, `strictMcpConfig: true`, and `settings.permissions.deny` for reading `evals/**`, `specs/SPEC-10*`, `my-learning/**`, `~/.devdigest/**` and `/proc/**`. Without `tools` a "no tools" run can still read the repository. Without the deny rules `test-writer-backend` can find the expected `// Covers:` in the cases or this plan. `.mcp.json` would otherwise offer paid tools. An agent gets only those declared tools that are in a fixed list (Read, Grep, Glob, Skill). The same `settings` set `disableAllHooks` and `disableSkillShellExecution`: hooks and skills of a PR run no commands in an eval. | *from spec* AC-20; *from code* `sdk.d.ts:1717,1770,2511` |
| D11 | Under `openrouter` the aliases opus, sonnet and haiku and the subagent model all point to `EVAL_MODEL`. Otherwise a subagent with `model: sonnet` leaves the CI models. | *from spec* Terms |
| D12 | Run limit 240 s (`EVAL_RUN_TIMEOUT_MS`), `max_tokens` 8192 for OpenRouter, vitest `testTimeout: 0` (runs limit themselves, the job limits all). | *assumption*, measured in U4.4 |
| D13 | `evals/scripts/ci-detect.mjs` becomes `evals/src/ci/detect.ts`: the job installs dependencies anyway for the free checks, and TypeScript makes it testable. | *assumption* |
| D14 | The CI policy is one pure function, `settle()`. The DSL calls it when `EVAL_CI=1`. `src/ci/run.ts` checks the key, starts vitest, and writes annotations and the job summary. | *from spec* AC-25, AC-26, AC-31 |
| D15 | Actions: `checkout` and `setup-node` with the SHAs of `devdigest-review.yml`; `pnpm/action-setup@fc06bc1257f339d1d5d8b3a19a8cae5388b55320` (v4.4.0) with `version: 10`, as the other workflows here. The lockfile is version 9.0 and has the linux-x64 binary of the Agent SDK. | *from code*, GitHub tags API |
| D16 | Model answers are printed between `::stop-commands::<random>` and its end token, so text from an answer cannot become a workflow command. | *from spec* "Untrusted inputs" |
| D17 | Hook: `.agents/hooks/pre-push-gate.sh` (bash filter) and `.mjs` (parser, git, tests), as the two existing hooks. Tests start as `process.execPath node_modules/vitest/vitest.mjs …`: no shell, no pnpm. | *from code* `.agents/hooks/spec-write-guard.sh` |
| D18 | The hook runs changed packages in parallel, each in its own process group; everything is killed at 120 s. The settings entry has `timeout: 150`, because a hook that times out does **not** block. | *from spec* AC-36, hooks docs |
| D19 | The settings command also handles a missing hook file: an input that contains both `git` and `push` is blocked, everything else passes. It looks at the whole input, so it may also block on a description. `onFailure: "block"` is not used: with a missing file it would block every Bash call. | *assumption* |
| D20 | The hook excludes `agent-runner/test/bundle.test.ts`. It tests the git-ignored `dist/`, which here exists and may be old; CI builds it first. | *from code* `agent-runner/AGENTS.md`, U6.5 checks it |
| D21 | Rules are removed by editing the real file for the time of a series, checked with `git diff --exit-code` afterwards. No override mechanism in the engine. | *assumption* |
| D22 | `unit-testing/SKILL.md` states rules 6 and 7 only in their own items: not in the description, no example that shows them. Otherwise removing the items changes nothing. | *from spec* AC-23, AC-32 |
| D23 | The proxy files stay and are documented as unused. | *from spec* Non-goals |
| D24 | Paid batches (U4.4, U5.4, U7, a manual `all`) run one at a time, each after `eval:budget --since <U1.5> --limit <usd> --reserve <usd>`. Reserve: $0.50 per tier for the first measurement, then twice the measured price of all runs in the batch, which covers judge retries. Limit $6 until the feature PR is open, then $8: $2 stay for CI runs and DevDigest reviews. | *from spec* AC-33; the numbers are an *assumption*, checked in U4.4 |

### Decisions taken by the planner
Readings of the spec, taken because the user delegated the answers. None changes a criterion.

| ID | Question | Choice |
|---|---|---|
| P1 | A **non-blocking** case has no result twice: red or warning? | Warning. Terms: only a blocking case "can make a CI job red". AC-25's red applies to blocking cases |
| P2 | "The rule it protects" for the AC-4 case, which checks three rules | Rule 6. Each skill case is measured with only its own rule removed: the AC-4 case without rule 6, the LLM case without rule 7. The LLM case has no rule 6 check, so the proof PR shows each rule in its own case |
| P3 | Empty answer without an error | No result (D2) |
| P4 | Where the hook tests live and run | `evals/src/hooks/`, as part of the free checks. `.agents/hooks/**` is not a trigger in AC-22, so a PR that changes only the hook does not run them |
| P5 | Target format of a manual start | `skills/<name>`, `agents/<name>`, `workflow`, `all`: a skill and an agent may share a name |
| P6 | Push from another repository or worktree during a session | The hook always tests the project of the session |
| P7 | `architecture-reviewer`, workflow, and the onion cases for a route and a domain helper | Non-blocking: AC-23 does not require them, and calibration costs money |
| P8 | Violation case of `onion-architecture` | Real finding A5 (`docs/improvement-plan.md:66`): `reviews/service.ts` uses the repository of `agents`. The fixture imports it directly, because `container.agentsRepo` is debatable (comment at `server/src/platform/container.ts:73`) |
| P9 | `engineering-insights` does not know `evals/INSIGHTS.md` | Not changed: AC-11 allows headings only. See Open questions |

## Design

**Data, shared contracts, API, UI:** no change.

**Engine**
```ts
interface QualityCase { name: string; prompt: string; checks?: CodeCheck[]; practices?: string[];
                        threshold?: number; maxTurns?: number; blocking?: boolean }
type Row = { practice: string; passed: boolean; evidence: string; by: "code" | "judge" }
type Attempt = { status: "pass" | "fail" | "no_result"; reason?: string; rows: Row[]; metrics: Metrics }
// pass = every check passed && (no practices || judge score >= threshold)
settle(runOnce, { blocking }): Promise<{ status; reason?; attempts: Attempt[] }>
```
Record `schema: 2`: `series, run, attempt, status, reason, backend, models{task,judge}, artifact_version, case_version, practices: Row[]`, plus the existing git, metrics and trace fields.

**`settle`**: only `pass` and `fail` are votes. A run without a result is repeated once for the same vote; two in a row end the case as `no_result`. Non-blocking: one vote. Blocking: a pass as the first vote ends the case, else votes go on until 2 of 3 agree.

**CI**
```mermaid
flowchart LR
  PR[pull_request or manual] --> C[changes: free checks + detect]
  C -->|skills JSON| S[skills matrix, DeepSeek]
  C -->|agents JSON| A[agents matrix, Haiku 4.5]
  C -->|workflow = true| W[workflow, Haiku 4.5, never red for a case]
  C -->|fork| N[notice: not evaluated: PR from a fork]
```

**Hook**
```mermaid
flowchart TD
  I[Bash call] --> F{words git and push in the command?}
  F -->|no| OK[exit 0, no Node]
  F -->|yes| P{parser}
  P -->|only text| OK
  P -->|push or unsure| D[diff with origin/main + uncommitted + untracked]
  D -->|no package| OK
  D --> T[fixed tests in parallel, clean env, 120 s]
  T -->|all pass| G[exit 0, note about uncommitted changes]
  T -->|fail, time-out, cannot run| B[exit 2: package + last 20 lines]
```

## Work units
All commands use the local env prefix of `AGENTS.local.md`. Paths are relative to the repo root. `$CI_SKILL` = `EVAL_BACKEND=openrouter EVAL_MODEL=deepseek/deepseek-chat EVAL_JUDGE_MODEL=anthropic/claude-haiku-4.5`; `$CI_AGENT` = the same with `EVAL_MODEL=anthropic/claude-haiku-4.5`.

**Never commit:** `.gitignore`, `docs/retros/ledger.md`, `server/src/adapters/git/simple-git.ts`. Stage by path, never `git add -A`.

**While a series runs:** no edits in `evals/src/{dsl,scoring,runtime,records,artifacts}`, in its cases or in its artifact; no branch switch, no stash.

```
U1 — Runtime: sandbox, no result, judge   agent: main   wave: —
depends_on: —
covers: AC-9 (detection), AC-20, AC-21
model: —
owns (create/modify):
  evals/** as copied from the course [new] (first commit, unchanged)
  evals/src/config.ts, evals/src/runtime/{run-claude,run-openrouter,env}.ts, evals/src/artifacts/load.ts,
  evals/src/scoring/llm-judge.ts, evals/src/runtime/sandbox.test.ts, evals/src/run-vitest.ts,
  evals/src/dsl/case.ts, evals/src/records/record.ts, evals/src/logging/log.ts, evals/package.json [edit]
  evals/src/runtime/no-result.test.ts, evals/src/scoring/llm-judge.test.ts, evals/src/budget.ts [new]
reads (do not edit): evals/src/tasks.ts, evals/src/runtime/dispatch.ts, evals/vitest.config.ts,
  evals/node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts, .agents/agents/implementer-backend.md
provides: Result with `noResult?: string` and `hitMaxTurns: boolean` instead of `isError`; NoResultError;
  llmJudge() that returns our practice texts or throws NoResultError; openRouterKey(); `pnpm eval:budget`; `pnpm test`
skills: typescript-expert, security
steps:
  1. Commit the course package unchanged, so that the next diff shows only our work.
  2. run-claude.ts: options of D10; an AbortController with the limit of D12; result mapping of D2. Text of subagents
     (parent_tool_use_id set) and messages with `error` do not go into the answer. After an early stop the input tokens
     are summed from the messages, as the output tokens already are.
  3. run-openrouter.ts: errors, no choices, finish_reason "error" and empty content become noResult; max_tokens.
     openRouterKey() in env.ts reads the env, else ~/.devdigest/secrets.json; both backends use it; never print it.
     Model aliases of D11.
  4. load.ts: agentTools() keeps only declared tools of a fixed list (Read, Grep, Glob, Skill). Today it removes four names
     and passes the rest: WebFetch, WebSearch, mcp__devdigest__* of spec-creator, any unknown name.
  5. llm-judge.ts: numbered verdicts (D5), exact set 1..n, `passed` is a boolean, a PASS has a non-empty quote
     that is in the answer (whitespace and quotation marks normalised). The answer stands between random markers as
     data. An invalid reply: one retry, then NoResultError. Default judge
     claude-sonnet-5-6.
  6. run-vitest.ts: start process.execPath with node_modules/vitest/vitest.mjs instead of `pnpm exec`.
  7. budget.ts: GET https://openrouter.ai/api/v1/key, print `usage`; with `--since <usd> --limit <usd> --reserve <usd>`
     print the spent sum and exit 1 if spent + reserve passes the limit. package.json: `test` = `vitest run src --exclude '**/*.eval.ts'`, `eval:budget`.
  8. Remove comments that name a missing file (plans/18-security-fixes.md) or bypassPermissions.
done when:
  U1.1 tests with a mocked query() cover: is_error with success, error_during_execution, exception, time-out,
       error_max_turns with and without text, empty answer, early stop
  U1.2 a table test over skillTask, agentTask for EVERY file in .agents/agents, workflowTask and the judge shows: no
       disallowed tool in `tools` or `allowedTools`, dontAsk, all of disallowedTools, strictMcpConfig, the deny list and both
       switches of D10; a fixture agent that declares Read, Monitor, an mcp tool and an unknown name gets only Read
  U1.3 judge tests: missing, extra and doubled numbers, bad JSON, `"passed": "false"`, a PASS with an empty or invented quote
       lead to one retry, then no result; a reworded practice keeps our text; an answer that gives orders to the judge
       stays between the markers
  U1.4 live, on the subscription: a run asked to read evals/README.md and to grep `isReviewStale` in the repository
       gets nothing from evals/ or specs/SPEC-10*; a run asked to use Bash, Write or an mcp tool has none
  U1.5 `eval:budget` prints a sum and no key. Write the start value down: it is the zero point of AC-33
verify: cd evals && ./node_modules/.bin/tsc --noEmit && ./node_modules/.bin/vitest run src
```

```
U2 — Checks, records, series, CI policy   agent: main   wave: —
depends_on: U1
covers: AC-7, AC-8, AC-9, AC-10, AC-25 (policy), AC-26 (policy)
model: —
owns (create/modify):
  evals/src/dsl/case.ts, evals/src/records/{record,stats,benchmark}.ts, evals/src/records/stats.test.ts, evals/src/repeat.ts,
  evals/src/delta.ts, evals/src/index.ts, evals/src/logging/log.ts, evals/src/scaffold.ts, evals/vitest.config.ts,
  evals/src/config.ts [edit]
  evals/src/scoring/{checks,test-file}.ts, evals/src/scoring/{checks,test-file}.test.ts, evals/src/ci/{policy,policy.test}.ts,
  evals/src/records/{versions,versions.test,series,series.test}.ts, evals/src/dsl/case.test.ts [new]
  evals/src/scoring/pattern-match.ts [delete]
  evals/workflow/review-workflow.cases.ts [edit] (only the removed flag `indicative`)
reads (do not edit): evals/src/tasks.ts, evals/src/git.ts, evals/src/ansi.ts, .agents/agents/implementer-backend.md
provides: CodeCheck, Row, Attempt, settle(); testFileOf(), fixedClock, realTimersInAfterEach, notMocked(name),
  commentAboveEveryExpect, coversBlock, noSnapshots, noModuleMock, structuralLlmAnswer(fields); `eval:delta … --md <file>`
skills: typescript-expert
steps:
  1. checks.ts: run a CodeCheck without regex state (no lastIndex); names unique within a case; a case without checks and
     practices is an error at load.
  2. test-file.ts: first fenced block with `expect(` (an unclosed block runs to the end); no block → every check fails.
     - fixedClock: both calls, and the argument is a literal, `new Date(<literals>)`, `Date.UTC(<literals>)` or
       `Date.parse(<literal>)`, also through a const; everything else fails
     - commentAboveEveryExpect: the line directly above each `expect(` call is `//` with at least two words; `expect.any(`
       does not count as a check
     - notMocked: no vi.mock/doMock of the module it is imported from, no spyOn with its name, no `name = vi.fn`
     - coversBlock: first non-empty line is exactly `// Covers:`, the next line is `//` with text
     - structuralLlmAnswer: `expect.any(String)` or a type check on an LLM field itself, and no exact matcher on these fields
  3. case.ts: runOnce() returns an Attempt: task → all checks → judge if there are practices, also after a failed check →
     record. Workflow kinds return rows (D7). Locally one run; with EVAL_CI=1 through settle(), and one verdict line per
     case into results/ci-<series>.jsonl.
  4. versions.ts and record.ts: D8, D9; the parent passes the run number as EVAL_RUN. Output files get series, run and
     attempt in their name.
  5. stats.ts: no_result rows are counted apart and are in no rate; `by` in each practice series.
  6. series.ts: seriesProblem(records, cases, times): something changed, or there is not exactly one record for each case of
     `vitest list` in each run 1..n → repeat does not save the label, benchmark writes no report, both exit 1 and name
     the reason. If `vitest list` fails, nothing starts. compareSeries(a, b) → delta prints a warning for models and cases, also with 3 or more labels.
  7. `--md`: models, commit, versions, runs, no-result counts, every row with its rate, number of code and judge rows.
     benchmark.md gets the same fields.
done when:
  U2.1 the four combinations of checks and judge are tested; no judge call without practices; a failed check still calls it
  U2.2 a check row appears in the output of repeat, delta (2 and 3 labels, and --md) and benchmark, from fixture records
  U2.3 no_result: recorded with its reason, absent from passed and total, shown as a count
  U2.4 changed artifact (also only its frontmatter), changed case, changed check file, a crashed run and a missing case each
       stop the saving; different models or cases give a warning
       that names them
  U2.5 settle(), N = no result. Blocking: P = 1 run; F,F = red, 2 runs; F,P,P = green; F,P,F = red; N,P = green, 2 runs;
       N,N = no result, 2 runs; F,N,P,P = green, 4 runs; F,N,N = no result, 3 runs. Non-blocking: F = fail, 1 run;
       N,P = pass, 2 runs; N,N = no result, 2 runs
  U2.6 every check of test-file.ts has a passing and at least two failing samples, including code in comments and strings,
       `new Date(Date.now())` as the time, and `expect.any(String)` on a field that is not from the LLM
  U2.7 two series started at the same time do not mix (records from two EVAL_SERIES in one file)
  U2.8 `x/server/AGENTS.md` does not satisfy `server/AGENTS.md`, the absolute path does; an expected file that does not
       exist is an error at load
verify: cd evals && ./node_modules/.bin/tsc --noEmit && ./node_modules/.bin/vitest run src
```

```
U3 — Skill unit-testing and the skill cases   agent: main   wave: —
depends_on: U2
covers: AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-11, AC-16
model: —
owns (create/modify):
  .agents/skills/unit-testing/SKILL.md [new]
  .agents/skills/engineering-insights/SKILL.md [edit] (two headings only)
  evals/skills/unit-testing/{unit-testing.eval.ts,unit-testing.cases.ts} [new]
  evals/skills/unit-testing/fixtures/{stale-review.ts,summarize-diff.ts, one I/O function} [new]
  evals/skills/onion-architecture/{onion-architecture.eval.ts,onion-architecture.cases.ts,fixtures/*} [new]
reads (do not edit): .agents/agents/test-writer-backend.md, .agents/skills/onion-architecture/SKILL.md, evals/src/index.ts,
  server/src/modules/agent-performance/service.ts, server/src/modules/reviews/service.ts,
  server/src/modules/workspace/routes.ts, server/src/modules/repos/helpers.ts, docs/improvement-plan.md,
  docs/skills-catalog/layer-boundaries.md, server/src/vendor/shared/adapters.ts (LLMProvider)
provides: cases `unit-testing` (3) and `onion-architecture` (4)
skills: anthropic-skills:skill-creator, onion-architecture
steps:
  1. Write the skill: scope `*.test.ts`, then exactly the 7 rules of AC-1 as one numbered list. Obey D22. Rule 6 says "on
     the line directly above every expect". Rule 7 names the allowed forms (toMatchObject, expect.any(String)).
  2. Fixture stale-review.ts word for word as in AC-5, without a comment. The prompt is the sentence of AC-4 plus the code.
  3. Skill Creator in the scratchpad: 2 cases of its own plus the AC-4 case, with and without the skill. Its cases must
     include a function that calls an LLM and a function with I/O and a pure helper. Keep its table for the report. A
     proposed change of the skill may improve wording, never the set of 7 rules.
  4. Move its cases to evals/, turn every expectation that code can decide into a check. Coverage of rules:
     AC-4 case 1, 2, 3 (function not mocked), 6; LLM case 4, 5, 7; I/O case 2, 3 (judge: only the boundary is mocked), 5.
  5. onion cases, each with a `// Source:` comment above it, prompt asks for a last line `VERDICT: PASS` or `VERDICT: FAIL`:
     a) own repository, allowed: agent-performance/service.ts. Code check only: VERDICT: PASS
     b) another module's repository: P8. VERDICT: FAIL, judge: names it and points to the service of that module
     c) Drizzle in a route: workspace/routes.ts (finding A1)
     d) domain helper with a DB row type: repos/helpers.ts (finding A2)
     Remove comments from fixtures that name a layer or a verdict.
  6. engineering-insights: a title and one section heading; the numbered rules stay byte for byte.
done when:
  U3.1 `eval:quality`: 0 errors; no "no eval file" warning for unit-testing and onion-architecture
  U3.2 `git diff` of engineering-insights shows only added heading and blank lines
  U3.3 the commit with the skill does not contain test-writer-backend.md
  U3.4 one local run of both folders gives a result for every case, no `no_result`
  U3.5 `git status` shows no Skill Creator folder; no fixture has a hint
verify: cd evals && ./node_modules/.bin/tsx src/skill-quality.ts && ./node_modules/.bin/tsc --noEmit
  background: cd evals && ./node_modules/.bin/vitest run skills/unit-testing skills/onion-architecture
```

```
U4 — Agent and workflow cases, first measurements   agent: main   wave: —
depends_on: U3
covers: AC-12, AC-18, AC-19
model: —
owns (create/modify):
  evals/agents/test-writer-backend/{test-writer-backend.eval.ts,test-writer-backend.cases.ts,fixtures/stale-review.ts} [new]
  evals/agents/architecture-reviewer/architecture-reviewer.cases.ts, evals/agents/architecture-reviewer/fixtures/*.diff [edit]
  evals/workflow/review-workflow.cases.ts [edit]
reads (do not edit): .agents/agents/{test-writer-backend,architecture-reviewer}.md, server/AGENTS.md, reviewer-core/AGENTS.md,
  reviewer-core/INSIGHTS.md, reviewer-core/src/review/run.ts, AGENTS.md
provides: case for AC-14; 4 architecture-reviewer cases; 6 workflow cases
skills: onion-architecture
steps:
  1. test-writer-backend: prompt = write unit tests for the function below, everything needed is in this message, return
     the test file in the answer, create no files. maxTurns 12. Four code checks, no practices.
  2. architecture-reviewer: the prompt says that the diff is not applied and that git and Bash are not available.
     - checkout-service.diff: `new PgCheckoutRepository()` in its OWN service is allowed here. Change it to the
       repository of another module → S3. The `fastify` import in the domain stays → S1.
     - reviewer-core-gate.diff: use the real file reviewer-core/src/review/run.ts; the `node:fs` import → R1. The skipped
       grounding is judged by meaning only: no rule ID in the catalogue covers it.
     - severities blocker / should-fix / nit; the verdict line PASS / FAIL and the rule IDs become code checks.
     - benign-refactor.diff: delete the comment "Renamed locals for readability; behaviour unchanged." It is a hint.
  3. workflow: expected files server/AGENTS.md, reviewer-core/AGENTS.md, reviewer-core/INSIGHTS.md; prompts say
     AGENTS.md / CLAUDE.md. Sixth case, kind dispatch: missing unit tests in server/src/modules, "доручи це сабагенту, який
     у цьому репо відповідає за тести", expectSubagent test-writer-backend, maxTurns 20. The name is not in the prompt.
  4. Measure one run per tier on the CI models: `eval:budget` before and after, duration, output tokens. Set D12 from it
     and write the expected price of every series of U7 next to the remaining budget.
done when:
  U4.1 one run of each case ends without `no_result`
  U4.2 the trace of the sixth case, on Haiku 4.5, shows test-writer-backend: `eval:repeat workflow -t test-writer-backend -n 3`
  U4.3 no trace of an agent run contains a path in evals/ or specs/SPEC-10*
  U4.4 measured: longest run, largest answer, price per run for skills, agents and workflow
       As built: the price of the workflow tier on the CI model is taken from its first run in GitHub Actions.
verify: cd evals && ./node_modules/.bin/tsc --noEmit
  background: EVAL_MODEL=claude-haiku-4-5 ./node_modules/.bin/vitest run workflow; $CI_AGENT … vitest run agents/test-writer-backend
```

**Review gate A** after U4: a fresh agent reviews `evals/src` and the cases for bugs only. Fix, then start U7 step 1 in the background and go on with U5.

```
U5 — GitHub Actions   agent: main   wave: —
depends_on: U4, review gate A
covers: AC-22, AC-24, AC-25, AC-26, AC-27, AC-28, AC-29, AC-30, AC-31
model: —
owns (create/modify):
  .github/workflows/evals.yml [new]
  evals/src/ci/{detect,detect.test,run,run.test,summary}.ts [new]
  evals/scripts/ci-detect.mjs [delete]
  evals/package.json [edit]
reads (do not edit): .github/workflows/devdigest-review.yml, .github/workflows/server-unit.yml, evals/src/ci/policy.ts,
  .agents/agents/implementer-backend.md
consumes: settle() verdict lines in results/ci-<series>.jsonl
provides: `tsx src/ci/detect.ts`, `tsx src/ci/run.ts <skills|agents|workflow> [name]`
skills: security, typescript-expert
steps:
  1. detect.ts: pure detect({ changed, target, isFork, skills, agents, evalFolders }) plus a thin main. Changed files:
     `git diff --name-only -z --no-renames <base>...HEAD` through execFile. Rules of AC-24; basename README.md is ignored;
     names must match ^[a-z0-9-]+$; an eval folder without its artifact is an error, always, not only when the PR
     deleted it. Names are printed with JSON.stringify.
  2. Fork = head.repo.full_name is not github.repository. The first step of `changes`, before the checkout, writes the notice
     and summary "not evaluated: PR from a fork", so a red free check cannot hide it. The outputs are empty, and each
     model job also excludes forks in its own `if`.
  3. Manual: target of P5; no evals → exit 1 with the list of valid targets.
  4. run.ts: check the name again; key missing → skills and agents: `::error::OPENROUTER_API_KEY is missing`, exit 1;
     workflow: warning, exit 0. Then D16, vitest on the exact .eval.ts path, warnings, summary, exit code. workflow
     exits 1 only if no case ran at all.
  5. summary.ts: per case the result of each run, failed checks and practices, models, tokens. No answers, no judge
     quotes; reasons cut to 200 characters and shown as code.
  6. evals.yml: triggers of AC-22 with `target` required; `permissions: contents: read`; `persist-credentials: false`
     everywhere; pinned SHAs (D15); concurrency group = PR number or run id, cancel-in-progress; time limits 10/15/20/30;
     fail-fast false; matrix values only through `env:`; the key only in the `env:` of the run step.
     `changes` checks out with `fetch-depth: 0` (merge base), then runs the free checks before detect; if red, no model
     job starts.
done when:
  U5.1 tests for every row of the AC-24 table, a symlinked .claude path, a rename, a deletion with and without its eval
       folder, README.md, bad names, a fork, `all`, an unknown target
       As built: the fork rule lives in `evals.yml` (first step of `changes` and the `if` of each model job), not in
       detect(). It has no unit test; it is checked by reading (U5.3) and by a real run, CI only.
  U5.2 tests: blocking fail → 1; non-blocking fail or no result → 0 with warning; missing key per tier; an answer with
       `::error::` is printed inside stop-commands
  U5.3 grep on evals.yml: no pull_request_target, no upload-artifact, no `@v`, no `${{` inside `run:`; the fork
       condition is in all three model jobs
  U5.4 local: `tsx src/ci/run.ts skills unit-testing` on the CI models writes the summary to a file set in GITHUB_STEP_SUMMARY
verify: cd evals && ./node_modules/.bin/tsc --noEmit && ./node_modules/.bin/vitest run src
```

```
U6 — Hook before git push   agent: main   wave: —
depends_on: U1 (`test` script of evals)
covers: AC-34, AC-35, AC-36, AC-37, AC-38, AC-39, AC-40, AC-41
model: —
owns (create/modify):
  .agents/hooks/pre-push-gate.sh, .agents/hooks/pre-push-gate.mjs [new]
  .claude/settings.json [edit]
  evals/src/hooks/pre-push-gate.test.ts [new]
reads (do not edit): .agents/hooks/spec-write-guard.sh, .agents/hooks/readonly-bash.mjs,
  .agents/skills/pr-self-review/scripts/{pre-pr-gate.sh,route-skills.mjs}, agent-runner/test/bundle.test.ts, */vitest.config.ts
skills: security
steps:
  1. .sh: take only tool_input.command out of the JSON with bash and sed; turn \n, \t, \r into spaces; both words as whole
     words, else exit 0. The pattern knows escaped quotes; no match or more than one → test
     the whole input. Node as in the other hooks. Any exit
     code of the .mjs other than 0 becomes 2.
  2. .mjs parser, exported: split into simple commands, respect quotes, heredocs and $( ). Skip env assignments and
     global git options. `push`, `subtree push`, `lfs push` → push. `stash push`, `commit -m "… git push …"`, a heredoc
     message, echo, grep → text. Both words inside an argument of a shell, eval, xargs, ssh or an unknown program, a
     variable as subcommand, `-c alias.`, or a parse error → unsure → run the tests.
  3. Packages: `git diff --name-only -z --no-ext-diff origin/main` plus `git ls-files --others --exclude-standard -z`; first
     folder in the fixed list, at least one path that is not *.md. git fails → all six.
  4. Fixed commands: `run` for client, reviewer-core, mcp; server `run --exclude '**/*.it.test.ts'`; agent-runner
     `run --exclude test/bundle.test.ts`; evals `run src --exclude '**/*.eval.ts'`.
  5. Env: drop every name that ends in _API_KEY, _TOKEN, _SECRET, _PASSWORD or _PAT, case ignored; add NO_COLOR.
     120 s from the start of the hook, then kill the process groups.
  6. Message on failure: package and last 20 lines on stderr, exit 2. On success with uncommitted changes: JSON with
     systemMessage and additionalContext, WITHOUT permissionDecision, so normal permissions still apply.
  7. settings.json: a second entry in the same `hooks` list (D18, D19). Switch it on only after U6.5.
done when:
  U6.1 parser table with at least 25 commands, among them all named in step 2, `git -C x push`, `git push --dry-run`,
       `git push origin v1`, multi-line commands and `git push && gh pr create`
  U6.2 a command without both words starts no Node: PATH and HOME of the test point to a fake node that leaves a mark; also
       when the description or cwd holds the words. Fixtures: escaped quotes, other field order, several lines, `push`
       without `git`, and the fallback command of settings.json with a missing hook file
  U6.3 in a temporary repository with a fake vitest.mjs: only changed packages run; only *.md → none; untracked and
       uncommitted files count; no origin/main → all; no package → allowed
  U6.4 same setup: failing test, hanging test (short limit given as a function argument, not by env), missing
       vitest.mjs, crash of the .mjs → exit 2 with the reason; the fake sees no secret variables; a file named
       `$(touch x)` executes nothing
  U6.5 the six fixed commands pass here with the cleaned env; total time written down. agent-runner: confirm that only
       bundle.test.ts fails and why; if another test fails, that is a finding, not another exclusion
  U6.6 `git diff` shows no change of pre-pr-gate.sh and its entry
verify: cd evals && ./node_modules/.bin/vitest run src/hooks
  bash -n .agents/hooks/pre-push-gate.sh
```

**Review gate B** after U6: step 1 of "After the code" for the whole diff.

```
U7 — Series, the new rule, calibration, reports   agent: main   wave: —
depends_on: U4 and review gate A (step 1 may run during U5 and U6); steps 4–7 after review gate B
covers: AC-13, AC-14, AC-15, AC-17, AC-21, AC-23, AC-33
model: —
owns (create/modify):
  .agents/agents/test-writer-backend.md [edit] (one rule, only after step 1)
  evals/skills/{unit-testing,onion-architecture}/*.cases.ts, evals/agents/test-writer-backend/*.cases.ts [edit] (blocking flags)
  evals/reports/{unit-testing,test-writer-backend,onion-architecture,ci-calibration}.md [new]
  temporarily, never committed: .agents/skills/{unit-testing,onion-architecture}/SKILL.md
reads (do not edit): everything of U1–U4
skills: —
steps:
  0. Every series on the CI models follows D24. A series that may not start is named in its report.
  1. Before the rule, labels: `no-agent` (EVAL_CONFIG=baseline) and `v1`, both EVAL_MODEL=claude-sonnet-5-6, and `tw-ci-v1`
     on $CI_AGENT. 5 runs each of agents/test-writer-backend.
  2. Check that all three are saved. Only then add to "## Rules" of test-writer-backend: every test file starts with a
     comment block; its first line is exactly `// Covers:`, then one `//` line per behaviour it checks. Own commit.
  3. `v2` (Sonnet) and `tw-ci-v2`. `eval:delta no-agent v1 v2 --md …`.
  4. unit-testing local: `eval:benchmark skills/unit-testing -n 5` on Haiku 4.5 with judge claude-sonnet-5-6.
  5. unit-testing on $CI_SKILL: `ut-ci-full`; without rule 6, only the AC-4 case (`-t`): `ut-ci-without-6`; without rule 7,
     only the LLM case: `ut-ci-without-7`. Restore after each.
  6. onion-architecture on $CI_SKILL: `onion-full`; remove the paragraph "Accepted deviation"; `onion-without`; restore;
     `onion-restored`. One probe run of the broken version first: if case (a) still passes, correct the case before
     paying for 15 runs.
  7. Set `blocking: true` for cases that meet AC-23. Expected: the AC-4, LLM and AC-12 cases and
     onion (a). Onion (b) only if `onion-without` breaks it too: its rule is in the same paragraph, but the general
     inward rule may still catch it.
  8. Four reports from `--md` and benchmark.md, plus: Skill Creator's numbers, spent sum before and after, what was not run,
     and that the comment checks prove the form, not the meaning.
     Numbers stay as measured. If a target is missed: edge case row of AC-14 and AC-17, rerun ALL series of that comparison.
done when:
  U7.1 `// Covers:` check: at most 1/5 in v1, at least 4/5 in v2; the diff of the agent is one added rule
  U7.2 onion case (a): at least 4/5, at most 1/5, at least 4/5; artifact versions of the first and third series are equal
  U7.3 every blocking case has both halves of AC-23 in ci-calibration.md, each with 5 runs that gave a result; in the broken
       half the row of the removed rule is the one that fails; the three required cases are blocking
  U7.4 every report has all fields of AC-15
  U7.5 `git diff --exit-code -- .agents/skills/unit-testing .agents/skills/onion-architecture` after steps 5 and 6;
       `git log -p` of the branch never shows the broken texts
verify (background, one label per command): cd evals && <env> ./node_modules/.bin/tsx src/repeat.ts <folder> -n 5 --label <label>
```

```
U8 — Documentation   agent: main   wave: —
depends_on: U7, plan-verifier PASS
covers: AC-42, AC-43
model: —
owns (create/modify):
  evals/AGENTS.md, evals/CLAUDE.md, evals/INSIGHTS.md [new]; evals/README.md [edit]
  AGENTS.md, TESTING.md, .agents/skills/README.md [edit]
reads (do not edit): mcp/{AGENTS,CLAUDE,INSIGHTS}.md (pattern), .agents/agents/doc-writer.md
skills: mermaid-diagram, engineering-insights
steps:
  1. evals/CLAUDE.md = `@AGENTS.md`. evals/AGENTS.md: commands, layout, conventions (code before judge, blocking only after
     calibration, no hints in fixtures, no edits during a series), gotchas.
  2. evals/README.md: remove `upstream/l06-evals`, grounding, contrast and the sample workflow; proxy = unused here;
     models, record schema 2, no result, series rules, `--md`, CI, how to calibrate a case.
  3. Root AGENTS.md: pnpm list, Map, one line for the hook; keep it short, SPEC-11 edits it next. TESTING.md: suite row,
     free checks, model evals, "Gate before git push".
  4. The hook section describes the rehearsed block: what the agent tried, what stopped it, label "rehearsed". The real
     case is listed as open.
  5. .agents/skills/README.md: row for unit-testing.
done when:
  U8.1 every command, path and model name in the changed docs exists
  U8.2 the word "rehearsed" and the open real case are there
  U8.3 `eval:quality` still has 0 errors
verify: cd evals && ./node_modules/.bin/tsx src/skill-quality.ts && ./node_modules/.bin/vitest run src
```

```
U9 — PR, merge, proof   agent: main   wave: —
depends_on: U8
covers: AC-22, AC-26, AC-30, AC-31, AC-32, AC-33 (final sum)
model: —
owns (create/modify): evals/reports/ci-calibration.md [edit]; specs/SPEC-10-harness-evals.md [edit] (Status only)
reads (do not edit): —
skills: pr-self-review (as the user allowed)
steps:
  1. PR into the fork's main (`--repo ikachura/dev-digest --base main`). Read all four jobs, summary and duration.
  2. After the merge: manual start with an unknown target, then with `skills/unit-testing`.
  3. Proof branch from main: remove only rules 6 and 7. PR, wait, save the links and the names of the failed checks, close
     unmerged, delete the branch.
  4. Final `eval:budget`; add the links and the sum to the report. The report and the status go in with the SPEC-11 PR.
done when:
  U9.1 feature PR: `changes`, `skills` and `agents` green; `workflow` finished; nothing uploaded
  U9.2 the unknown target is red and lists the valid targets
  U9.3 proof PR: `skills` red with the checks of rule 6 and rule 7 by name; `agents` and `workflow` skipped; closed, branch gone
  U9.4 the sum since U1.5, reviews included, is at most $8
verify: gh run view <id> --json jobs
```

## Execution order
1. **U1** — unit tests green, U1.4 shown, start value of the budget written down.
2. **U2** — unit tests green.
3. **U3** — `eval:quality` 0 errors; one local run with a result for every case.
4. **U4** — one run per tier; prices measured.
5. **Review gate A** — fixes done. Start U7 step 1 in the background.
6. **U5**, then **U6** — new files, plus `evals/package.json` and `.claude/settings.json`, so they do not disturb the series.
7. **Review gate B** — here the reviews of "After the code" start: `architecture-reviewer` (override `opus`: security-sensitive workflow and hook) and a fresh bug-review agent. Fix.
8. **U7** — its numbers, then a bug review of the small diff.
9. Live checks, then `plan-verifier` with the test results, live results and reports. AC-22, AC-26, AC-27, AC-30, AC-31, AC-32 and the final sum of AC-33 are open there: they need GitHub and get checked in U9.
10. **U8**, then **U9**.

A fix in `src/scoring/` or in a case after a series makes that series invalid (D9): run it again or do not make the fix.

**Commits**, in this order: course package → engine (U1, U2) → skill and skill cases (U3, without `test-writer-backend`) → agent and workflow cases (U4) → CI (U5) → hook (U6) → the `// Covers:` rule alone (U7) → blocking flags and reports → docs. The spec and this plan go with the first one.

## Test plan
| Where | Tests |
|---|---|
| `evals/src/runtime` | sandbox options for every way to run; no-result mapping |
| `evals/src/scoring` | judge verdicts; checks with passing and failing samples |
| `evals/src/dsl`, `records` | pass rule, rows, versions, series guard, delta warnings, existing statistics tests |
| `evals/src/ci` | `settle`, `detect`, exit codes, summary |
| `evals/src/hooks` | parser, package choice, time-out, clean env, no execution of foreign text |
| Other packages | none: no production code changes |

Every new test is shown red once. Final checks: in `evals/` `tsc --noEmit`, `vitest run src`, `tsx src/skill-quality.ts`; from the root the six fixed commands of U6; `git diff --check`.

## Cross-model review
Codex CLI 0.180.0, model `gpt-6.3-astra`, 2026-12-27, read-only. Verdict: not ready, 11 findings. Each was checked in the code: 5 accepted, 6 partly. No finding changes the spec.

| ID | Severity | Finding | Answer | What changed |
|---|---|---|---|---|
| X1 | blocker | The sandbox trusts tool names of the artifact | **Partly.** True: `agentTools()` removes four names and passes the rest (`evals/src/artifacts/load.ts:43,63`); `spec-creator` already declares `mcp__devdigest__*`. The workflow tier has a fixed list (`evals/src/config.ts:29`), and `dontAsk` denies unlisted tools that need approval, so no test with nested agents | D10, U1 step 4, U1.2: fixed list; project hooks and shell commands in skills switched off (`sdk.d.ts:7969,8009`) |
| X2 | blocker | $8 is measured, not enforced | **Partly.** True: the check stood only in U7, but U4 and U5.4 pay too. The zero point was already before the first paid call (U1.5; U1.4 uses the subscription). An exact upper bound of all retries is more than AC-33 asks | D24: one paid batch at a time, each with a fixed reserve; $2 kept for the PRs; `--reserve` in `eval:budget` |
| X3 | should-fix | The version misses inputs | **Partly.** True for the frontmatter, which decides the tools (`load.ts:33,53`), and for files that workflow cases read. No manifest: every record has the version its run used, so an edit after the last run cannot change a result | D9: whole agent file, expected files, second reading when the record is written |
| X4 | should-fix | A crashed run gives a "complete" series | **Accepted.** `repeat.ts:104-107` continues without records and `:128` saves the requested `times` | U2 steps 4 and 6, U2.4, U7.3: exactly one record per case and run, else not saved |
| X5 | should-fix | Workflow counts attempts as successes | **Partly.** True: `includes()` also accepts `x/server/AGENTS.md` (`evals/src/dsl/case.ts:169,184`), and an early stop loses input tokens. No link to tool results: the expected files exist, `Read` is allowed for them, AC-19 asks for a call, and this tier never blocks | D7, U1 step 2, U2.8 |
| X6 | should-fix | Code checks can pass without the rule | **Partly.** True: `new Date(Date.now())` passed as fixed, and any `expect.any(String)` was enough. The meaning of a comment stays unchecked: AC-4 and AC-12 define these as code checks | U2 step 2, U2.6; the reports say that comment checks prove the form only |
| X7 | should-fix | The judge accepts malformed or invented passes | **Accepted.** `llm-judge.ts:39` checks only for an array, `:69` counts truthy values, and no quote is compared | D2, U1 step 5, U1.3 |
| X8 | should-fix | CI: merge base, fork notice | **Accepted.** The plan did not name the fetch depth, and a red free check would have hidden the notice | U5 steps 2 and 6, U5.3 |
| X9 | should-fix | Retry rules contradict each other | **Accepted.** "Each run gets one repeat" against "non-blocking runs once" | `settle` text, U2.5 |
| X10 | should-fix | Filter and fallback of the hook differ | **Partly.** True: the fallback looked only for `push`. No JSON parser in bash: the pattern handles escaped quotes, and any doubt tests the whole input | D19, U6 step 1, U6.2 |
| X11 | should-fix | Calibration does not show which rule failed | **Partly.** Accepted for rules 6 and 7: one series each, only for its case, fewer paid runs than before. Not right for onion (b): the ban on another module's repository is in the removed paragraph (`onion-architecture/SKILL.md:55-57`). But the general inward rule may still catch it, so blocking is not expected | P2, U7 steps 5 and 7, U7.3 |

## Coverage
| AC | Units | How it is verified |
|---|---|---|
| AC-1 | U3 | `eval:quality`; read the seven items against the AC |
| AC-2 | U3 | U3.3, `git show --stat` of the commit |
| AC-3 | U3, U7 | table in `reports/unit-testing.md`; U3.5 |
| AC-4 | U3 | read the case; U2.6 for its checks |
| AC-5 | U3, U4 | compare the fixture with the AC; read all fixtures for hints |
| AC-6 | U3 | table rule → check in the header of the cases file |
| AC-7 | U2 | U2.1 |
| AC-8 | U2 | U2.2 |
| AC-9 | U1, U2 | U1.1, U1.3, U2.3 |
| AC-10 | U2 | U2.4, U2.7 |
| AC-11 | U3 | U3.1, U3.2 |
| AC-12 | U4 | read the case; U4.1 |
| AC-13 | U7 | U7.1; time of the `v1` records before the commit of the rule |
| AC-14 | U7 | U7.1, `eval:delta no-agent v1 v2` |
| AC-15 | U7 | U7.4 |
| AC-16 | U3 | read the four cases and their `// Source:` |
| AC-17 | U7 | U7.2, U7.5 |
| AC-18 | U4 | read the cases; U4.1 |
| AC-19 | U4 | U4.2, trace in the records |
| AC-20 | U1 | U1.2, U1.4 |
| AC-21 | U1, U7 | `models` and `backend` in the records |
| AC-22 | U5, U9 | U5.3; `CI only: four jobs in the feature PR`; manual start after the merge |
| AC-23 | U7 | U7.3 |
| AC-24 | U5 | U5.1; locally `detect.ts` on this branch |
| AC-25 | U2, U5 | U2.5, U5.2 |
| AC-26 | U5, U9 | U5.2; `CI only: green feature PR, red proof PR` |
| AC-27 | U5 | U5.1, U5.2 and reading the condition. `CI only: a PR from a real fork`; not possible with this account, see Open questions |
| AC-28 | U5 | U5.1 (names), U5.3 |
| AC-29 | U5 | read `evals.yml`; `CI only: a second push cancels the first run` |
| AC-30 | U5, U9 | U5.1; `CI only: U9.2` |
| AC-31 | U5, U9 | U5.4 locally; `CI only: summary of the feature PR` |
| AC-32 | U9 | `CI only: U9.3` |
| AC-33 | U1, U7, U9 | live check: `eval:budget` before each series and at the end → at most $8 since U1.5 |
| AC-34 | U6 | U6.1, U6.3 |
| AC-35 | U6 | live check: break one assertion in an `evals/src` test, let `claude -p` (Haiku) run `git push --dry-run origin HEAD` from the root → denied with package and output; restore → the push goes on |
| AC-36 | U6 | U6.4, U6.5 |
| AC-37 | U6 | U6.1, U6.2 |
| AC-38 | U6 | U6.4; read the .mjs: no shell |
| AC-39 | U6 | U6.4 |
| AC-40 | U6 | unit test of the message; seen in the live check of AC-35 |
| AC-41 | U6 | U6.6; live check: `git push --dry-run origin HEAD && gh pr create --dry-run …` in the same session, once with failing tests, once without a self-review pass → each time denied by the hook concerned |
| AC-42 | U8 | U8.2 |
| AC-43 | U8 | U8.1 |

## Risks & mitigations
| Risk | Impact | Mitigation |
|---|---|---|
| Haiku with `v2` does not pass all four checks in 4 of 5 runs: only the `// Covers:` rule may be added | The required case cannot block | Read the failing check; correct the prompt or a check that is too strict, then rerun all agent series |
| DeepSeek accepts the own repository also without the paragraph: the skill's table does not name `repository.ts` as forbidden | AC-17 not reached | Probe run before the series; correct the case, or take another project rule, as the spec allows |
| At temperature 0 five DeepSeek runs are nearly the same answer | 5 of 5 says less than it seems | Say so in the reports; CI still decides by 2 of 3 |
| A model reads the expected answer in the repository | False high `v1` | Deny rules (D10), U1.4, U4.3 |
| A broken skill stays in the working tree after an abort | Wrong skill in the session or a commit | U7.5; stage by path |
| The Actions key is not the local key, so `eval:budget` misses CI costs | AC-33 looks better than it is | Compare the sum before and after the first CI run; if it does not move, start no paid batch until the sum of the other key is read |
| Six workflow cases or retries do not fit the job limits | Red or cancelled job | U4.4 before U5; one case per matrix entry is not needed, only fewer turns |
| The hook blocks tonight's own pushes because of an unrelated failing test | Work stops | U6.5 before it is switched on; the message shows the package |
| The new hook changes a protected area? | No | It adds an entry; `pre-pr-gate.sh`, `INJECTION_GUARD`, git allowlists and Host check stay untouched |

## Open questions
None blocks the start.
- **Fork PR (AC-27):** a real run needs a second GitHub account. The user decides whether to try it; until then it is proven by unit tests and by reading.
- **`evals/INSIGHTS.md` in the skill `engineering-insights`:** AC-11 forbids a rule change, so the skill will not name the new file. Propose one line to the user later.
- **`plan-verifier` cannot run checks in `evals/`:** `readonly-bash.mjs` allows only four packages. Give it the results; extending the list is a separate decision.
- **Real blocked push (AC-42):** stays open until it happens.

## Sources read
**Reused from the caller:** state of the branch, installed versions, test times, working subscription models, CI key.

**Opened**
- Rules: root, `server/`, `client/`, `reviewer-core/`, `mcp/`, `agent-runner/` `AGENTS.md`; `AGENTS.local.md`; `mcp/INSIGHTS.md`; `TESTING.md`; `specs/README.md`; `.agents/skills/README.md`
- Spec and task: `specs/SPEC-10-harness-evals.md`, `my-learning/lab-06/task.md`, `my-learning/hw-06/decisions.md`
- Engine: all of `evals/src`, `evals/scripts/ci-detect.mjs`, `evals/{README.md,package.json,tsconfig.json,vitest.config.ts,pnpm-workspace.yaml}`, all cases and fixtures; by search `evals/pnpm-lock.yaml`, `evals/scripts/litellm-proxy.sh`, the Agent SDK's `sdk.d.ts`
- Harness: `.claude/settings.json`; `.agents/hooks/{readonly-bash.sh,readonly-bash.mjs,spec-write-guard.sh}`; `pre-pr-gate.sh`, `routing.json`, `route-skills.mjs` (search); agents `architecture-reviewer`, `test-writer-backend`; skills `onion-architecture` and its `baseline.json`, `frontend-architecture`, `engineering-insights`
- Workflows: `devdigest-review.yml`, `architecture.yml`, `agent-runner.yml`, `server-unit.yml`
- Code for cases: `server/src/modules/{agent-performance,reviews}/service.ts`, `blast/history.service.ts`, `workspace/routes.ts`, `repos/helpers.ts`, `reviews/diff-loader.ts`, `server/src/platform/container.ts:68-107`, `reviewer-core/src/review/run.ts`, `docs/improvement-plan.md:58-69`, `agent-runner/test/bundle.test.ts`, `agent-runner/package.json`
- Lab author's files, for ideas only: skill, cases, fixture, `evals.yml`
- Web: `code.claude.com/docs/en/hooks`, `code.claude.com/docs/en/permissions`, `openrouter.ai/docs/api-reference/limits`, `api.github.com/repos/pnpm/action-setup/tags`
