# Spec: Harness evals | Spec ID: SPEC-10 | Status: implemented
Supersedes: —

## Problem and why
Our skills, subagents and `AGENTS.md` change often, and nothing shows when a change makes them worse. This feature adds regression evals for them: run locally through the Claude Code subscription and in GitHub Actions through OpenRouter. It covers the lab of lesson L06 and two optional homework items: evals of an own skill, and a test gate before `git push`.

The engine in `evals/` comes from the course. It was written for a repository with another layout, so it has to be adapted.

## Goals / Non-goals

**Goals**
- A `unit-testing` skill with a measured effect.
- Evals of two skills, two agents and the whole harness, where code checks everything it can and a model judges only meaning.
- A CI workflow that evaluates only what a PR changed and is safe in a public repository.
- A hook that stops an agent from pushing with failing tests.

**Non-goals**
- Evals of the product's reviewer agents (the homework's Eval Pipeline, a separate spec).
- Evals for every skill and agent.
- Changes of the `main` ruleset. A red eval job is visible, but GitHub itself does not stop the merge.
- Use of `unit-testing` in `/pr-self-review` or in `test-writer-backend`, and rewriting old tests by its rules.
- Changes of `test-writer-frontend`.
- Cheap non-Anthropic models for agents and workflow (the supplied proxy stays unused).
- Raw results as uploaded CI files.

## Terms
- **Artifact** — a skill, an agent or the project instructions under test.
- **Code check** — a named check of the answer by code (text, regex or function), without a model.
- **Judge practice** — a yes/no statement about meaning, decided by a model with a verbatim quote.
- **Test file in the answer** — the first fenced code block that contains `expect(`. If there is none, all code checks on it fail.
- **No result** — the provider returned an error instead of an answer, or the judge did not return a verdict for every practice. A run that used up its turns is a normal result, scored on what it wrote.
- **Series** — several runs of the same cases under one label.
- **Blocking case** — a case that can make a CI job red. Every other case only reports.
- **Free checks** — typecheck and unit tests of `evals/`, and `pnpm eval:quality`. They call no model.
- **CI models** — `deepseek/deepseek-chat` for skills, `anthropic/claude-haiku-4.5` for agents, workflow and every judge, through OpenRouter.

## User stories
- **US-1**: As a developer, I want the unit-test rules in one skill, so that any agent can apply them.
- **US-2**: As a developer, I want to measure an artifact with, without and before a change, so that I keep only what helps.
- **US-3**: As a developer, I want a PR that breaks a skill or agent to get a red check.
- **US-4**: As a repository owner, I want the evals to be safe for secrets and limited in cost.
- **US-5**: As a user, I want an agent to be unable to push while the tests fail.

## Acceptance criteria (EARS)
The check type is in brackets: **unit** — test without a model; **static** — free check or reading the files; **series** — recorded model runs; **CI** — a real run in GitHub Actions; **live** — a manual check in a session.

### Skill `unit-testing`
- **AC-1** (US-1) [static]: The system SHALL have the skill `.agents/skills/unit-testing/SKILL.md` for plain `*.test.ts` files, with exactly these rules:
  1. a fixed clock: `vi.useFakeTimers()` and `vi.setSystemTime()` with a fixed date;
  2. clean-up after each test, with `vi.useRealTimers()` in `afterEach`;
  3. mocks only at I/O boundaries, never of the function under test;
  4. the LLM only through a fake provider;
  5. no snapshots of dynamic output;
  6. a `//` comment with the expected behaviour on the line directly above every `expect`;
  7. an LLM answer is checked by its structure, not by its text.
- **AC-2** (US-1) [static]: `test-writer-backend` SHALL stay unchanged in the commit that adds the skill. Rules 1, 2, 6 and 7 are new for this repository, not taken from the agent.
- **AC-3** (US-2) [series]: Skill Creator SHALL test the skill on 2–3 cases of its own and on the case of AC-4, each with and without the skill. The result SHALL be in the report of AC-15, and its working folder SHALL not be committed.

### Cases and scoring
- **AC-4** (US-2) [static]: The skill's evals SHALL have our own case: the prompt "Напиши юніт-тести для функції isReviewStale" with the function's code, and four code checks: rule 1; rule 2; `isReviewStale` itself is not mocked; rule 6.
- **AC-5** (US-2) [static]: The function SHALL be a fixture only, as in the lab slides: `Review { id; createdAt: Date; status: "open" | "merged" | "dismissed" }`, `STALE_AFTER_DAYS = 7`, and `isReviewStale`, which returns false unless the status is open, and otherwise whether at least 7 days passed since `createdAt` by `Date.now()`. No fixture in `evals/` SHALL have a comment that hints at the expected answer.
- **AC-6** (US-2) [static]: The cases of Skill Creator SHALL be moved to `evals/skills/unit-testing/`. Together with AC-4 they SHALL check each of the 7 rules at least once, and at least one case SHALL test a function that calls an LLM.
- **AC-7** (US-2) [unit]: A case SHALL pass only if all its code checks pass and its judge practices reach the threshold. A case without judge practices SHALL make no judge call. A failed code check SHALL not skip the judge.
- **AC-8** (US-2) [unit]: Every code check SHALL have its own row, like a judge practice, in the output of repeat, delta and benchmark.
- **AC-9** (US-2) [unit]: IF a run gives no result, THEN it SHALL be recorded with the reason and SHALL not count as passed or failed in any rate.
- **AC-10** (US-2) [unit]: Each record SHALL hold the models and the versions of the artifact and the case. IF the artifact or a case changes during a series, THEN the series SHALL not be saved under its label. IF two compared series differ in models or cases, THEN `eval:delta` SHALL show a warning that names the difference.
- **AC-11** (US-2) [static]: `pnpm eval:quality` SHALL end with 0 errors. For this, `engineering-insights` SHALL get at least two headings and no change of its rules. `unit-testing` and `onion-architecture` SHALL have no "no eval file" warning.

### Agents, own skill and workflow
- **AC-12** (US-2) [static]: `test-writer-backend` SHALL have one case with the function of AC-5: write the unit tests, return the test file in the answer and create no files; at most 12 turns. Its code checks SHALL be the first three of AC-4, and that the first line of the test file is `// Covers:` followed by at least one `//` line with a behaviour.
- **AC-13** (US-2) [static]: WHEN series `v1` is recorded, and not before, the section "Rules" of `test-writer-backend` SHALL get one new rule and no other change: every test file starts with a comment block `// Covers:` that lists the behaviours it checks.
- **AC-14** (US-2) [series]: Three series of 5 runs, `no-agent`, `v1` and `v2`, SHALL be recorded for this case and compared in one table. The `// Covers:` check SHALL pass in at most 1 of 5 runs in `v1` and in at least 4 of 5 in `v2`.
- **AC-15** (US-2) [static]: Each comparison SHALL have a short Markdown report in `evals/reports/`: `unit-testing` with and without the skill (Skill Creator, and 5 + 5 runs of `eval:benchmark`), AC-14, AC-17 and AC-23. A report SHALL name the models, commit, artifact versions, number of runs, the rate of every check and practice, how many are decided by code and how many by the judge, and the runs without a result.
- **AC-16** (US-2) [static]: `onion-architecture` SHALL have 3–4 cases based on real code or real review findings of this repository, each naming its source outside the prompt. One SHALL show a service that creates its own module's repository (allowed) and one a service that uses another module's repository (violation).
- **AC-17** (US-2) [series]: Three series of 5 runs on the CI models SHALL show the regression of `onion-architecture`: with the full skill, without the "Accepted deviation" paragraph of its section 2, and with the paragraph restored. The case where one service has both repositories, its own module's (allowed) and another module's (violation), SHALL pass in at least 4, at most 1 and at least 4 of 5 runs. The row that fails without the paragraph SHALL be "the repository of its own module is not reported". The case with only the allowed repository stays as a guard against false findings. The wording of the paragraph MAY be improved before the first of the three final series, with its meaning unchanged. The restored file SHALL be identical to the first one, and the broken one SHALL never be committed to `main`.
- **AC-18** (US-2) [static]: The supplied cases SHALL be adapted to this repository: the workflow cases expect `server/AGENTS.md`, `reviewer-core/AGENTS.md` and `reviewer-core/INSIGHTS.md`; the `architecture-reviewer` cases expect the rules S1, S3 and R1 and the severities blocker, should-fix and nit.
- **AC-19** (US-2) [series]: WHEN a session is asked to add missing unit tests in `server/src/modules` through the subagent responsible for tests, without its name, the trace SHALL show a call of `test-writer-backend`. This SHALL be the sixth workflow case.
- **AC-20** (US-4) [unit]: In every eval the model under test SHALL be unable to run commands, write files or use the web.
- **AC-21** (US-2) [static]: Local runs SHALL use the subscription: skills and workflow on Haiku 4.5, the series of AC-14 on `claude-sonnet-5-6`, the judge on `claude-sonnet-5-6`. Local runs on the CI models are allowed for AC-17 and AC-23.

### GitHub Actions
- **AC-22** (US-3) [CI]: `.github/workflows/evals.yml` SHALL start on a pull request that changes `.agents/skills/**`, `.agents/agents/**`, `.claude/**`, the root `AGENTS.md` or `CLAUDE.md`, `evals/**` or the workflow itself, and manually. It SHALL have four jobs: `changes`, `skills`, `agents` and `workflow`.
- **AC-23** (US-3) [series]: A case SHALL be blocking only if on the CI models it passed in at least 4 of 5 runs, and in at most 1 of 5 with the rule it protects removed. A case that only guards against false findings has no such rule and needs the first half. At least these SHALL be blocking: the case of AC-4, a case for rule 7, and the case of AC-12.
- **AC-24** (US-3) [unit]: Job `changes` SHALL run the free checks and be red if one fails, and SHALL select:

  | Changed file | Evals that run |
  |---|---|
  | `.agents/skills/<name>/**`, `evals/skills/<name>/**` | this skill |
  | `.agents/agents/<name>.md`, `evals/agents/<name>/**` | this agent |
  | root `AGENTS.md`, `CLAUDE.md`, `.claude/settings.json`, any agent, `evals/workflow/**`, `evals/src/**` | workflow |

  A changed artifact without evals SHALL be listed as "no evals". `README.md` files are not artifacts. IF an artifact was deleted but its eval folder is still there, THEN the job SHALL be red and name the folder.
- **AC-25** (US-3) [unit]: WHEN a blocking case fails, it SHALL run again, at most twice, and the result reached by 2 of 3 runs SHALL decide. A case that passes at once SHALL run once. A run without a result SHALL be repeated once; IF there is again no result, THEN the job SHALL be red with "no result" and the reason, not as a failed case.
- **AC-26** (US-3) [CI]: `skills` and `agents` SHALL be red if a blocking case fails. A failed non-blocking case SHALL be a warning. `workflow` SHALL never be red because of a missed case, a run without a result or a missing key; it SHALL show them as warnings.
- **AC-27** (US-4) [CI]: IF the PR comes from a fork, THEN the model jobs SHALL be skipped with the visible text "not evaluated: PR from a fork", and the free checks SHALL run. IF the key is missing in another run, THEN `skills` and `agents` SHALL be red and name `OPENROUTER_API_KEY`.
- **AC-28** (US-4) [static]: The workflow SHALL use `pull_request`, never `pull_request_target`; have only `contents: read`; pin actions to full commit SHAs; keep no git credentials after checkout; and give the key only to the steps that run models. Names of skills and agents from the PR SHALL match `[a-z0-9-]+` and SHALL never be inserted into shell text. IF a name does not match, THEN `changes` SHALL be red.
- **AC-29** (US-4) [static]: A new push SHALL cancel the unfinished run of the same PR. The time limits SHALL be 10 minutes for `changes`, 15 for each skill, 20 for each agent and 30 for `workflow`.
- **AC-30** (US-3) [CI]: A manual start SHALL require a target: one skill, one agent, `workflow` or `all`. IF the target has no evals, THEN the run SHALL fail and list the valid targets.
- **AC-31** (US-3) [CI]: The job summary SHALL show for each case the result of every run, the checks and practices that failed, the models and the tokens. The full answers SHALL be only in the job log; nothing SHALL be uploaded.
- **AC-32** (US-3) [CI]: WHEN this feature is in `main` and a proof PR removes only rules 6 and 7 from `unit-testing`, that PR SHALL get a red `skills` job that names the checks of both rules, and no model run in `agents` and `workflow`. It SHALL be closed unmerged and its branch deleted.
- **AC-33** (US-4) [live]: All OpenRouter spending of this feature, with the DevDigest reviews of its PRs, SHALL be at most $8. The spent sum SHALL be read before each series on the CI models and each `all` run, and written in the reports. IF a series could pass the limit, THEN it SHALL not start, and the report SHALL say what was not run.

### Hook before `git push`
- **AC-34** (US-5) [unit]: WHEN an agent in Claude Code calls Bash with a `git push`, the hook SHALL run the fixed test command of every package (`server`, `client`, `reviewer-core`, `agent-runner`, `mcp`, `evals`) that differs from `origin/main` in more than `*.md` files, uncommitted changes included. The commands SHALL need no Docker, network or model. IF `origin/main` cannot be read, THEN all packages SHALL be tested. IF no package has to be tested, THEN the push SHALL be allowed.
- **AC-35** (US-5) [live]: IF a test command fails, THEN the hook SHALL deny the push and show the package and the last 20 lines of its output. IF all pass, THEN the push SHALL go on.
- **AC-36** (US-5) [unit]: IF the tests take more than 120 seconds in total, or a test command or the hook itself cannot run, THEN the push SHALL be denied with the reason.
- **AC-37** (US-5) [unit]: IF a command does not contain both words `git` and `push`, THEN the hook SHALL let it through without starting Node, git or tests. Both words only inside other text, such as a commit message, SHALL not start tests. IF the hook cannot tell whether a command is a push, THEN it SHALL run the tests.
- **AC-38** (US-5) [unit]: The hook SHALL never execute text from the command, branch names, file names or a PR. The test commands SHALL be fixed in the hook's own files.
- **AC-39** (US-5) [unit]: The test commands SHALL get an environment without variables that end in `_API_KEY`, `_TOKEN`, `_SECRET`, `_PASSWORD` or `_PAT`. The hook SHALL not print the environment or the content of secret files.
- **AC-40** (US-5) [unit]: The tests run on the working tree. IF it has uncommitted changes, THEN the hook's message SHALL say that the pushed commit can differ.
- **AC-41** (US-5) [live]: The hook SHALL work next to the existing `pre-pr-gate.sh`, whose behaviour SHALL not change. A command with both `git push` and `gh pr create` SHALL have to pass both.
- **AC-42** (US-5) [static]: The documentation SHALL describe one block: what the agent tried and what stopped it. A rehearsed block SHALL be labelled "rehearsed", and the real case SHALL stay listed as open until one happens.

### Documentation
- **AC-43** (US-1) [static]: `evals/` SHALL have `AGENTS.md`, `CLAUDE.md` and `INSIGHTS.md` like the other packages. The root `AGENTS.md`, `TESTING.md`, `.agents/skills/README.md` and `evals/README.md` SHALL describe the evals, the skill, the workflow and the hook as they are in this repository.

## Known limits
- The evals must read the PR's version of the skills, hooks and workflow. So someone with write access can change them in a PR and reach the key. Forks get no key.
- Small series show large effects only: 4 of 5 and 5 of 5 are the same result.
- The hook sees only Bash calls of Claude Code. It does not see a push inside a script or alias, or from the user's terminal.
- The hook runs the tests of the checked-out branch, so a foreign branch must be read before it is checked out and pushed.

## Edge cases
| Case | Covered by |
|---|---|
| Only `.agents/...` paths appear in a diff, because `.claude/skills` and `.claude/agents` are symlinks | AC-24 |
| A model uses up its turns: a normal result, scored on what it wrote | Terms, AC-7 |
| The judge returns fewer verdicts than practices | AC-9, AC-25 |
| OpenRouter is down or out of credit | AC-9, AC-25 |
| An artifact is edited while its series runs | AC-10 |
| The numbers of AC-14 or AC-17 are not reached: the report shows them as they are, the case or the rule's text is corrected, and all series of the comparison run again; for AC-17 another rule specific to this project may be taken | AC-14, AC-15, AC-17 |
| A changed artifact has only non-blocking cases: green with warnings | AC-26 |
| A PR changes many artifacts | AC-24, AC-29, AC-33 |
| A skill or agent is renamed or deleted | AC-24 |
| The hook runs in a folder without installed dependencies | AC-36 |
| Push of a tag or `--dry-run` | treated as a push, AC-34 |

## Non-functional
- **Cost:** AC-33. Local evals use the subscription; no API key is used for them.
- **Security:** AC-20, AC-27, AC-28, AC-38, AC-39.
- **Speed:** AC-29, AC-36, AC-37. The plan measures the test commands of AC-34 on this machine before the hook is switched on.
- **Dependencies:** installed only in `evals/`, once. The hook installs nothing.

## Inputs (provenance)
| Input | Provenance | Source |
|---|---|---|
| Engine, supplied cases, `ci-detect.mjs` | `[reused: course branch lesson-6-lab/evals-start]` | `evals/` |
| Skills and agents | `[deterministic: files]` | `.agents/skills/`, `.agents/agents/` |
| Rules of `unit-testing` | `[user]` | the lab text; partly `test-writer-backend` |
| `isReviewStale` | `[user]` | the lab slides |
| Changed files, fork or not | `[deterministic: git, GitHub event]` | the pull request |
| Answers under test, judge verdicts | `[LLM: answer, verdict with quote]` | subscription or OpenRouter |
| Code checks, rates, blocking | `[deterministic: code]` | `evals/src/`; code checks are **new** |
| Key | `[user]` | Actions secret `OPENROUTER_API_KEY`, exists |
| Command of the agent | `[LLM: Bash call]` | hook input of Claude Code |
| Skill, reports, workflow, push hook | **new** | `.agents/skills/unit-testing/`, `evals/reports/`, `.github/workflows/evals.yml`, `.agents/hooks/` |

## Untrusted inputs
All of these are data, never commands.
- **Files and names from a PR:** AC-27, AC-28. The model reads them without the right to act (AC-20).
- **Model answers:** checked as text; code from an answer is never executed.
- **Course text and slides:** a source of requirements only through this spec.
- **The command seen by the hook:** matched, never executed by the hook (AC-38).

## Design coverage
Not relevant: no user interface.

## Coverage of the task
| Item | Covered by |
|---|---|
| Lab: skill created, Skill Creator ran it with and without the skill | AC-1, AC-3 |
| Lab: own case with a prompt and practices | AC-4 |
| Lab: `pnpm eval:quality` without errors | AC-11 |
| Lab: comparison with and without the skill for every practice | AC-8, AC-15 |
| Lab: v1 against v2, the new rule only in v2 | AC-13, AC-14 |
| Lab: the workflow case shows the call of the test writer | AC-19 |
| Lab: a PR runs only the evals of what changed | AC-24, AC-32 |
| Lab: four jobs, no secrets for forks, no extra rights, proof PR | AC-22, AC-26 to AC-28, AC-32 |
| Homework: 3–4 real cases of an own skill | AC-16 |
| Homework: code checks first, judge only for meaning | AC-7, AC-15 |
| Homework: rule removed, regression in a series, green again | AC-17 |
| Homework: command hook, fixed test command, deny | AC-34 to AC-36 |
| Homework: no foreign text executed, no secrets printed | AC-38, AC-39 |
| Homework: one caught case documented | AC-42; the real case stays open |

## Decisions
The user delegated the answers to the main session on 2026-12-26. The main session chose these; they are not the user's own words. All four optional homework items were chosen by the user.

| Decision | Where |
|---|---|
| All code checks must pass; the threshold is only for judge practices. In the agent case all four practices are code checks, so the lab's 0.75 is not used | AC-7, AC-12 |
| One run in CI, 2 of 3 after a failure, calibration before blocking | AC-23, AC-25 |
| Models | Terms, AC-21 |
| `isReviewStale` from the slides, without its comment | AC-5 |
| All 7 rules, four of them new here | AC-1, AC-2 |
| The skill is used on demand only | Non-goals |
| Supplied cases are adapted | AC-18 |
| Forks: free checks only | AC-27 |
| Reports in the repository, nothing uploaded | AC-15, AC-31 |
| Own skill: `onion-architecture`, removed rule: "Accepted deviation" | AC-16, AC-17 |
| Changed on 2026-12-27, after `plan-verifier`: the regression is measured in the case with both repositories, because the case with only the allowed one passes on the CI models also without the paragraph (5 of 5); the paragraph's wording may be improved before the final series | AC-17 |
| Hook: only changed packages, 120 seconds, closed on doubt | AC-34 to AC-37 |
| $8 for this feature, $12 for the homework | AC-33 |

## Assumptions
Made while writing, without a question. The approver confirms them.

| Assumption | Where |
|---|---|
| The judge also runs when a code check failed, so that comparisons have no gaps | AC-7 |
| A case against false findings is calibrated only by its pass rate | AC-23 |
| A leftover eval folder of a deleted artifact makes `changes` red | AC-24 |
| `workflow` stays green also without a key or a result | AC-26 |
| The regression of `onion-architecture` runs on the CI models, so that it is also its calibration | AC-17 |

## [NEEDS CLARIFICATION]
None.
