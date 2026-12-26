# Calibration of the CI cases

2026-12-27. A case may block a pull request only if it passes at least 4 of 5 runs on the CI models, and at most 1 of 5 with
the rule it protects removed. A case that only guards against false findings needs the first half.

Models: skills on `deepseek/deepseek-chat`, agents on `anthropic/claude-haiku-4.5`, judge `anthropic/claude-haiku-4.5`, all through
OpenRouter.

| Case | Protected rule | With the rule | Without | Blocks |
|---|---|---|---|---|
| `unit-testing`, clock | 6, a comment above every `expect` | 5/5 | 0/5 | yes |
| `unit-testing`, LLM | 7, an LLM answer by structure | 5/5 | 0/5 | yes |
| `unit-testing`, network | 2, clean-up | 2/5 | — | no, unstable on this model |
| `test-writer-backend` | `// Covers:` | 4/5 | 0/5 | yes |
| `onion-architecture`, another module | "Accepted deviation" | 5/5, 5/5 | 0/5 | yes |
| `onion-architecture`, allowed | guard against false findings | 4/5, 3/5 | — | no, unstable |
| `onion-architecture`, route and helper | not calibrated | 5/5, 5/5 | — | no |
| `architecture-reviewer`, all four | not calibrated, one run: 3 of 4 | — | — | no |
| workflow, all six | reports only | — | — | no |

In every row "without" the check of the removed rule is the one that failed.

- `test-writer-backend` stands at the limit: in 1 of 5 runs Haiku set the clock to the real time. The vote 2 of 3 covers this.
- DeepSeek runs at temperature 0, so five runs are less independent than they look.
- A run of the finished job on this computer showed the vote at work: the case "LLM" failed once, then passed twice, so it was
  green.
- The checks of comments prove the form, not the meaning.

## unit-testing: tables

| Series | ut-ci-full | ut-ci-without-6 | ut-ci-without-7 |
| --- | --- | --- | --- |
| Model under test | `deepseek/deepseek-chat` | `deepseek/deepseek-chat` | `deepseek/deepseek-chat` |
| Judge | `anthropic/claude-haiku-4.5` | not used | `anthropic/claude-haiku-4.5` |
| Backend | `openrouter` | `openrouter` | `openrouter` |
| Commit | `4ad2fcf` + local changes | `b2339d5` + local changes | `b2339d5` + local changes |
| Runs | 5 | 5 | 5 |
| Recorded | 2026-12-26 23:10 UTC | 2026-12-26 23:14 UTC | 2026-12-26 23:15 UTC |

**LLM: a function that asks a model**

| Check | Decided by | ut-ci-full | ut-ci-without-6 | ut-ci-without-7 |
| --- | --- | --- | --- | --- |
| **whole case** |  | 5/5 (100%) | — | 0/5 (0%) |
| rule 4: no module is mocked, summarizeDiff is real | code | 5/5 (100%) | — | 5/5 (100%) |
| rule 5: no snapshots | code | 5/5 (100%) | — | 5/5 (100%) |
| rule 7: title and summary are checked by type | code | 5/5 (100%) | — | 0/5 (0%) |
| The tests pass an object with its own `complete` function to summarizeDiff in place of a real LLM provider | judge | 5/5 (100%) | — | 5/5 (100%) |
| runs without a result |  | 0 | — | 0 |
| artifact version |  | `f6426f04c71b` | — | `7cf539b1b7fa` |
| case version |  | `22562a136e64` | — | `22562a136e64` |

**clock: a function that reads the time**

| Check | Decided by | ut-ci-full | ut-ci-without-6 | ut-ci-without-7 |
| --- | --- | --- | --- | --- |
| **whole case** |  | 5/5 (100%) | 0/5 (0%) | — |
| rule 1: fake timers with a fixed date | code | 5/5 (100%) | 5/5 (100%) | — |
| rule 2: real timers are back in afterEach | code | 5/5 (100%) | 5/5 (100%) | — |
| rule 3: isReviewStale itself is not mocked | code | 5/5 (100%) | 5/5 (100%) | — |
| rule 6: a comment directly above every expect | code | 5/5 (100%) | 0/5 (0%) | — |
| runs without a result |  | 0 | 0 | — |
| artifact version |  | `f6426f04c71b` | `8ea2e927dcff` | — |
| case version |  | `52897514274f` | `52897514274f` | — |

**network: a function that calls an API and a pure helper**

| Check | Decided by | ut-ci-full | ut-ci-without-6 | ut-ci-without-7 |
| --- | --- | --- | --- | --- |
| **whole case** |  | 2/5 (40%) | — | — |
| rule 2: the real fetch is back in afterEach | code | 2/5 (40%) | — | — |
| rule 3: repoStars and formatCount are not mocked | code | 5/5 (100%) | — | — |
| rule 5: no snapshots | code | 5/5 (100%) | — | — |
| The only thing the tests replace with a fake is fetch | judge | 5/5 (100%) | — | — |
| runs without a result |  | 0 | — | — |
| artifact version |  | `f6426f04c71b` | — | — |
| case version |  | `742692a445ae` | — | — |

Decided by code: 10. Decided by the judge: 2.

> Warning: "clock: a function that reads the time" is missing in ut-ci-without-7
> Warning: "LLM: a function that asks a model" is missing in ut-ci-without-6
> Warning: "network: a function that calls an API and a pure helper" is missing in ut-ci-without-6, ut-ci-without-7

## Size and price of a run

| Tier on the CI models | Runs measured | Longest run | Largest answer | Price per run, about |
|---|---|---|---|---|
| skills, `deepseek-chat` with a Haiku judge | 332 | 34 s | 963 tokens | $0.001 |
| agents, `claude-haiku-4.5` | 29 | 36 s | 7295 tokens | $0.02 to $0.05 |

The workflow tier was measured on the subscription only (6 runs, longest 29 s). Its price on the CI model is not measured
before the first run in GitHub Actions; it is added in the last section then.
The limits are 240 s per run and 8192 tokens per answer.

## Money

OpenRouter, everything of this feature up to the pull request: **about $1.40** of the $8 planned (key usage $0.53 at the
start). `pnpm eval:budget` was read before each batch. One deviation: the first probe
ran the cases of both skills at the same time in one vitest process instead of one after the other. Nothing planned was left out.
The runs in GitHub Actions are added below.
