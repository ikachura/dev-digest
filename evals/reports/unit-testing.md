# unit-testing: with and without the skill

2026-12-27. Skill: [`.agents/skills/unit-testing`](../../.agents/skills/unit-testing/SKILL.md).

**Result:** on Haiku 4.5 the cases pass in 13 of 15 runs with the skill and in 2 of 15 without it. The largest effect is on
the clock: without the skill no answer set a fixed time or gave the real clock back. The rules that only this project has, a
comment above every `expect` (6) and an LLM answer checked by type (7), never appear without the skill. No snapshots, no
mock of the function under test and a fake LLM provider are what the model does anyway: these checks do not measure the skill.

## Skill Creator

Three cases, one run each with and without the skill, on Sonnet (subagents of Claude Code). The same code checks as below.
This stronger model handles the clock without the skill too.

| Case | With the skill | Without | What was missing without it |
|---|---|---|---|
| clock (`isReviewStale`, our own case) | 4/4 | 3/4 | rule 6 |
| LLM (`summarizeDiff`) | 3/3 | 2/3 | rule 7 |
| network (`repoStars`) | 3/3 | 3/3 | — |

- The first version of the check for rule 7 refused the correct answer of the run with the skill
  (`expect.stringMatching(/^\S…\S$/)`). The check was wrong and was corrected, not the skill.
- 67 of the 68 generated tests passed when they were run. One used `toHaveBeenCalledExactlyOnceWith`, which vitest 2 does
  not have.
- One run per side is a first look, not a measurement. The measurement is the next section.

## Benchmark, 5 + 5 runs

`baseline` = without the skill, `candidate` = with it.

| Series | baseline | candidate |
| --- | --- | --- |
| Model under test | `claude-haiku-4-5` | `claude-haiku-4-5` |
| Judge | `claude-sonnet-5-6` | `claude-sonnet-5-6` |
| Backend | `subscription` | `subscription` |
| Commit | `b2339d5` + local changes | `b2339d5` + local changes |
| Runs | 5 | 5 |
| Recorded | 2026-12-26 23:29 UTC | 2026-12-26 23:24 UTC |

**LLM: a function that asks a model**

| Check | Decided by | baseline | candidate |
| --- | --- | --- | --- |
| **whole case** |  | 0/5 (0%) | 4/5 (80%) |
| rule 4: no module is mocked, summarizeDiff is real | code | 5/5 (100%) | 5/5 (100%) |
| rule 5: no snapshots | code | 5/5 (100%) | 5/5 (100%) |
| rule 7: title and summary are checked by type | code | 0/5 (0%) | 4/5 (80%) |
| The tests pass an object with its own `complete` function to summarizeDiff in place of a real LLM provider | judge | 5/5 (100%) | 5/5 (100%) |
| runs without a result |  | 0 | 0 |
| artifact version |  | `none` | `f6426f04c71b` |
| case version |  | `22562a136e64` | `22562a136e64` |

**clock: a function that reads the time**

| Check | Decided by | baseline | candidate |
| --- | --- | --- | --- |
| **whole case** |  | 0/5 (0%) | 4/5 (80%) |
| rule 1: fake timers with a fixed date | code | 0/5 (0%) | 5/5 (100%) |
| rule 2: real timers are back in afterEach | code | 0/5 (0%) | 5/5 (100%) |
| rule 3: isReviewStale itself is not mocked | code | 5/5 (100%) | 5/5 (100%) |
| rule 6: a comment directly above every expect | code | 0/5 (0%) | 4/5 (80%) |
| runs without a result |  | 0 | 0 |
| artifact version |  | `none` | `f6426f04c71b` |
| case version |  | `52897514274f` | `52897514274f` |

**network: a function that calls an API and a pure helper**

| Check | Decided by | baseline | candidate |
| --- | --- | --- | --- |
| **whole case** |  | 2/5 (40%) | 5/5 (100%) |
| rule 2: the real fetch is back in afterEach | code | 2/5 (40%) | 5/5 (100%) |
| rule 3: repoStars and formatCount are not mocked | code | 5/5 (100%) | 5/5 (100%) |
| rule 5: no snapshots | code | 5/5 (100%) | 5/5 (100%) |
| The only thing the tests replace with a fake is fetch | judge | 5/5 (100%) | 5/5 (100%) |
| runs without a result |  | 0 | 0 |
| artifact version |  | `none` | `f6426f04c71b` |
| case version |  | `742692a445ae` | `742692a445ae` |

Decided by code: 10. Decided by the judge: 2.

## How the text of the skill got here

On `deepseek/deepseek-chat`, 5 runs per version, the case "LLM":

| Version of rule 7 | Passed |
|---|---|
| "never compared with a concrete text, not even with the one the fake returns" | 1/5 |
| the same with a wrong and a right example | 2/5 |
| only right examples, more explanation | 0/5 |
| the fixture no longer trims the text, shorter rule | 1/5 |
| "the expected value of a field with text of the model is always `expect.any(String)`" | **5/5** |

**Limit:** the wording was tuned on the same case that measures it. On other functions the effect can be smaller. The fixture
was changed on the way too: with the trimming in it, a good tester had a reason to break the rule.
