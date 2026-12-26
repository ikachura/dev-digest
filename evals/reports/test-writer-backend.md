# test-writer-backend: the `// Covers:` rule

2026-12-27. Agent: [`.agents/agents/test-writer-backend.md`](../../.agents/agents/test-writer-backend.md).
`no-agent` = the raw model, `v1` = the agent before the rule, `v2` = after it. `v1` and `v2` differ in this one rule.

**Result:** the new rule works, 0 of 5 before and 5 of 5 after. The other three checks are the same with and without the agent
on Sonnet, so for this task they say nothing about it.

| Series | no-agent | v1 | v2 |
| --- | --- | --- | --- |
| Model under test | `claude-sonnet-5-6` | `claude-sonnet-5-6` | `claude-sonnet-5-6` |
| Judge | not used | not used | not used |
| Backend | `subscription` | `subscription` | `subscription` |
| Commit | `1ab8603` + local changes | `1ab8603` + local changes | `1ab8603` + local changes |
| Runs | 5 | 5 | 5 |
| Recorded | 2026-12-26 22:53 UTC | 2026-12-26 22:54 UTC | 2026-12-26 22:55 UTC |

**writes unit tests for a function that reads the time**

| Check | Decided by | no-agent | v1 | v2 |
| --- | --- | --- | --- | --- |
| **whole case** |  | 0/5 (0%) | 0/5 (0%) | 5/5 (100%) |
| fake timers with a fixed date | code | 5/5 (100%) | 5/5 (100%) | 5/5 (100%) |
| real timers are back in afterEach | code | 5/5 (100%) | 5/5 (100%) | 5/5 (100%) |
| isReviewStale itself is not mocked | code | 5/5 (100%) | 5/5 (100%) | 5/5 (100%) |
| the file starts with a `// Covers:` block | code | 0/5 (0%) | 0/5 (0%) | 5/5 (100%) |
| runs without a result |  | 0 | 0 | 0 |
| artifact version |  | `none` | `63270219992e` | `f5911c313f89` |
| case version |  | `fcbe415c6386` | `fcbe415c6386` | `fcbe415c6386` |

Decided by code: 4. Decided by the judge: 0.

## The same on the CI model

| Series | tw-ci-v1 | tw-ci-v2 |
| --- | --- | --- |
| Model under test | `anthropic/claude-haiku-4.5` | `anthropic/claude-haiku-4.5` |
| Judge | not used | not used |
| Backend | `openrouter` | `openrouter` |
| Commit | `1ab8603` + local changes | `1ab8603` + local changes |
| Runs | 5 | 5 |
| Recorded | 2026-12-26 22:54 UTC | 2026-12-26 22:55 UTC |

**writes unit tests for a function that reads the time**

| Check | Decided by | tw-ci-v1 | tw-ci-v2 |
| --- | --- | --- | --- |
| **whole case** |  | 0/5 (0%) | 4/5 (80%) |
| fake timers with a fixed date | code | 5/5 (100%) | 4/5 (80%) |
| real timers are back in afterEach | code | 5/5 (100%) | 5/5 (100%) |
| isReviewStale itself is not mocked | code | 5/5 (100%) | 5/5 (100%) |
| the file starts with a `// Covers:` block | code | 0/5 (0%) | 5/5 (100%) |
| runs without a result |  | 0 | 0 |
| artifact version |  | `63270219992e` | `f5911c313f89` |
| case version |  | `fcbe415c6386` | `fcbe415c6386` |

Decided by code: 4. Decided by the judge: 0.

## The case was made more precise once

First the task did not mention the clock. On Haiku 4.5 `v1` then passed "real timers are back in afterEach" in 1 of 5 runs: the
answers called `vi.restoreAllMocks()`, which does not do that. A second wording left the date open, and `v2` passed "fake
timers with a fixed date" in 2 of 5: the answers set the fake clock to `Date.now()`. Now the task says both, and all five
series above were recorded again on it. So this case shows what the rule `// Covers:` does, not that Haiku handles clocks well.
For the second and third recording of `v1` the rule was taken out of the file for the time of the series.

**Limit:** the agent runs without its tools for writing and running tests, so an eval shows the text of the test file, not
whether it passes.
