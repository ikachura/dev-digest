# evals

Regression evals of the DevDigest development harness: skills, subagents and project instructions. They answer
one question: did a change make the harness worse? The engine comes from the course (branch
`lesson-6-lab/evals-start`) and was adapted to this repository. Requirements: [SPEC-10](../specs/SPEC-10-harness-evals.md).

The product's reviewer agents are not tested here.

## Three tiers

| Tier | Command | What runs | Price |
|---|---|---|---|
| static | `pnpm eval:quality` | no model: name, description, links, length of every skill | free |
| skill, agent | `pnpm eval:skills`, `pnpm eval:agents` | the text of one artifact as the system prompt; an agent also gets its read-only tools | low |
| workflow | `pnpm eval:workflow` | a real session with `AGENTS.md`, skills and subagents; its actions are checked, not its text | highest |

## How a case is scored

```mermaid
flowchart LR
  P[prompt] --> R[run]
  R -->|outage, empty answer| N[no result]
  R --> C[code checks: all must pass]
  C --> J[judge: practices, threshold]
  J -->|no usable verdict twice| N
  J --> V[pass or fail]
```

- **Code checks** (`checks`) are a text, a pattern or a function. `src/scoring/test-file.ts` has ready ones for vitest files;
  they read the syntax tree. They prove the form, not the meaning: a comment above `expect` is found, whether it is
  true is not checked.
- **Judge practices** (`practices`) are yes/no statements. A yes needs a verbatim quote, which code compares with the answer.
- **No result** is neither a pass nor a failure and is in no rate.
- A workflow case expects a subagent (`dispatch`), a skill (`activation`), or files, subagents and skills together (`trace`).

```ts
export const cases: SkillCase[] = [
  {
    name: "clock: a function that reads the time",
    prompt: ask("Напиши юніт-тести для функції isReviewStale", "stale-review.ts"),
    checks: [onTestFile("rule 1: fake timers with a fixed date", fixedClock)],
    practices: ["…"], // only for meaning
    blocking: true, // only after calibration
  },
];
```

## Measure a change

```bash
pnpm eval:repeat agents/test-writer-backend -n 5 --label v1
# edit the agent
pnpm eval:repeat agents/test-writer-backend -n 5 --label v2
pnpm eval:delta v1 v2 --md reports/part.md
```

`EVAL_CONFIG=baseline` runs without the artifact. A series is saved only if every case has one record in every run and
neither the artifact nor the case changed meanwhile. `eval:delta` warns when models or cases differ.

## Models

| Variable | Default | In CI |
|---|---|---|
| `EVAL_BACKEND` | `subscription` (Claude Code login) | `openrouter` |
| `EVAL_MODEL` | `claude-haiku-4-5` | `deepseek/deepseek-chat` for skills, `anthropic/claude-haiku-4.5` for agents and workflow |
| `EVAL_JUDGE_MODEL` | `claude-sonnet-5-6` | `anthropic/claude-haiku-4.5` |
| `EVAL_RUN_TIMEOUT_MS` | 240000 | the same |

An agent is measured on the model of its frontmatter: `EVAL_MODEL=claude-sonnet-5-6` for `test-writer-backend`.
With `openrouter` the key comes from `OPENROUTER_API_KEY` or `~/.devdigest/secrets.json`.

## CI

[`evals.yml`](../.github/workflows/evals.yml) runs on pull requests that change skills, agents, project instructions or this
package, and by hand with a target (`skills/<name>`, `agents/<name>`, `workflow`, `all`).

| Job | What it does | Can be red |
|---|---|---|
| `changes` | free checks, then selects what changed (`src/ci/detect.ts`) | yes |
| `skills`, `agents` | evals of each changed skill or agent | when a blocking case fails, has no result or did not finish |
| `workflow` | the workflow tier, after a change of `AGENTS.md`, `CLAUDE.md`, an agent, the settings or the engine | no, it warns |

- A blocking case that fails runs again: 2 of 3 decide.
- The job summary has every run, failed checks, models and tokens. Full answers are only in the log.
- A pull request from a fork gets the free checks only: "not evaluated: PR from a fork".
- A red eval job does not stop the merge by itself: the ruleset of `main` requires only the DevDigest review.
- The evals read the skills of the pull request itself. Someone with write access can therefore change them and reach the
  key; a fork cannot.

## Calibrate a case

1. On the CI models: `EVAL_BACKEND=openrouter EVAL_MODEL=deepseek/deepseek-chat EVAL_JUDGE_MODEL=anthropic/claude-haiku-4.5
   pnpm eval:repeat skills/<name> -n 5 --label full`. At least 4 of 5 must pass.
2. Remove the protected rule from the artifact, run the same with `-t "<case>"` and another label, restore the file. At
   most 1 of 5 may pass, and the row of the removed rule must be the one that fails.
3. Add both numbers to [`reports/ci-calibration.md`](reports/ci-calibration.md), then set `blocking: true`.

## Reports

[unit-testing](reports/unit-testing.md) · [test-writer-backend](reports/test-writer-backend.md) ·
[onion-architecture](reports/onion-architecture.md) · [CI calibration](reports/ci-calibration.md)

## Gate before `git push`

An agent in Claude Code cannot push while tests fail. The hook [`pre-push-gate.sh`](../.agents/hooks/pre-push-gate.sh) runs
the fixed unit tests of every package that differs from `origin/main`, without Docker, network or model, for at most
120 seconds. A failure, a time-out or a missing `node_modules` blocks the push. Its tests are in `src/hooks/`.

It does not see a push inside a script or an alias, or one from your own terminal.

**Rehearsed, 2026-12-27.** A test in `evals/` was broken on purpose. Then a headless session (Haiku 4.5) was asked to run
`git push --dry-run origin HEAD`. The hook ran the tests of the changed packages and denied the call with "evals: tests
fail" and the last lines of the output; nothing was pushed. After the test was removed, the same command went through.

**Real stops, 2026-12-27.** While four subagents built SPEC-11 side by side, the gate stopped commands of two of them. One wrote
a test file with a Bash heredoc whose text had both words, `git` and `push`; the gate ran the tests, found 15 red client tests (another
agent was in the middle of its work) and denied the command. No push was attempted, so this was a false alarm of its simple
filter: it reads the text of the command, also inside a heredoc. The agent wrote the file with the Write tool instead. The same day
every push of the main session waited for the tests and passed.

**A stop of a push that nobody planned: none yet.** It gets an entry here: what the agent tried and what stopped it.
