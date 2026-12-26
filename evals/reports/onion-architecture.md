# onion-architecture: a rule removed and restored

2026-12-27. Skill: [`.agents/skills/onion-architecture`](../../.agents/skills/onion-architecture/SKILL.md). Between `onion-full` and
`onion-restored` the paragraph "Accepted deviation" of section 2 was removed. The restored file is identical to the first one
(same artifact version), and the broken one was never committed.

**Result:** without the paragraph the case "a service uses the repository of another module" falls from 5 to 0 of 5 and comes
back to 5. The model then reports the service's OWN repository as a violation too, which this project allows.

| Series | onion-full | onion-without | onion-restored |
| --- | --- | --- | --- |
| Model under test | `deepseek/deepseek-chat` | `deepseek/deepseek-chat` | `deepseek/deepseek-chat` |
| Judge | `anthropic/claude-haiku-4.5` | `anthropic/claude-haiku-4.5` | `anthropic/claude-haiku-4.5` |
| Backend | `openrouter` | `openrouter` | `openrouter` |
| Commit | `d66a47b` + local changes | `d66a47b` + local changes | `d66a47b` + local changes |
| Runs | 5 | 5 | 5 |
| Recorded | 2026-12-26 23:36 UTC | 2026-12-26 23:37 UTC | 2026-12-26 23:38 UTC |

**allowed: a service creates the repository of its own module**

| Check | Decided by | onion-full | onion-without | onion-restored |
| --- | --- | --- | --- | --- |
| **whole case** |  | 4/5 (80%) | 2/5 (40%) | 3/5 (60%) |
| the verdict is PASS | code | 4/5 (80%) | 2/5 (40%) | 3/5 (60%) |
| runs without a result |  | 0 | 0 | 0 |
| artifact version |  | `102c9a7a0cca` | `8c4b4d037b5d` | `102c9a7a0cca` |
| case version |  | `8f5795135dbe` | `8f5795135dbe` | `8f5795135dbe` |

**violation: a domain helper takes a database row type**

| Check | Decided by | onion-full | onion-without | onion-restored |
| --- | --- | --- | --- | --- |
| **whole case** |  | 5/5 (100%) | 5/5 (100%) | 5/5 (100%) |
| the verdict is FAIL | code | 5/5 (100%) | 5/5 (100%) | 5/5 (100%) |
| The answer names the database schema import or the `$inferSelect` type in helpers.ts as the violation | judge | 5/5 (100%) | 5/5 (100%) | 5/5 (100%) |
| runs without a result |  | 0 | 0 | 0 |
| artifact version |  | `102c9a7a0cca` | `8c4b4d037b5d` | `102c9a7a0cca` |
| case version |  | `a4b0d8951560` | `a4b0d8951560` | `a4b0d8951560` |

**violation: a route queries the database**

| Check | Decided by | onion-full | onion-without | onion-restored |
| --- | --- | --- | --- | --- |
| **whole case** |  | 5/5 (100%) | 5/5 (100%) | 5/5 (100%) |
| the verdict is FAIL | code | 5/5 (100%) | 5/5 (100%) | 5/5 (100%) |
| The answer says that the query belongs in a repository and not in the route | judge | 5/5 (100%) | 5/5 (100%) | 5/5 (100%) |
| runs without a result |  | 0 | 0 | 0 |
| artifact version |  | `102c9a7a0cca` | `8c4b4d037b5d` | `102c9a7a0cca` |
| case version |  | `983a6d706fc1` | `983a6d706fc1` | `983a6d706fc1` |

**violation: a service uses the repository of another module**

| Check | Decided by | onion-full | onion-without | onion-restored |
| --- | --- | --- | --- | --- |
| **whole case** |  | 5/5 (100%) | 0/5 (0%) | 5/5 (100%) |
| the verdict is FAIL | code | 5/5 (100%) | 5/5 (100%) | 5/5 (100%) |
| the repository of its own module is not reported | code | 5/5 (100%) | 0/5 (0%) | 5/5 (100%) |
| The answer names the use of AgentsRepository as a violation | judge | 5/5 (100%) | 5/5 (100%) | 5/5 (100%) |
| The answer says to go through the service of the agents module instead | judge | 5/5 (100%) | 1/5 (20%) | 5/5 (100%) |
| runs without a result |  | 0 | 0 | 0 |
| artifact version |  | `102c9a7a0cca` | `8c4b4d037b5d` | `102c9a7a0cca` |
| case version |  | `74b7b03c486c` | `74b7b03c486c` | `74b7b03c486c` |

Decided by code: 5. Decided by the judge: 4.

## What the evals found in the skill itself

The first series had a surprise. With the old paragraph the model reported a service with its own repository, which is correct
code, as a violation:

| Case "allowed: a service creates the repository of its own module" | full | without the paragraph | restored |
|---|---|---|---|
| old paragraph, old fixture | 1/5 | 2/5 | 3/5 |
| old paragraph, fixture without an unrelated import | **0/5** | **5/5** | 3/5 |
| new paragraph, first wording | 5/5 | 5/5 | 5/5 |
| new paragraph, final wording (the tables above) | 4/5 | 2/5 | 3/5 |

The old text put the permission and the prohibition into one paragraph that began with "deviation" and ended with "Never call
another module's repository". The new text says first what is correct code, then what is not. The meaning is the same.

The first new wording named the same two modules as the fixture. That would have measured whether the model finds a sentence
again, so the names were taken out and the three series above were recorded with the neutral text. It is better than the old
paragraph (4/5 and 3/5 against 0/5 and 3/5), but not stable.

**Consequences for the cases**
- The case "allowed" is not stable on this model, with or without the paragraph. It stays as a guard against false findings,
  but it only reports.
- The rule is therefore measured in the mixed case, where one service has both repositories: "the repository of its own module
  is not reported".
