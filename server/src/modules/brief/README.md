# `brief` — PR Brief

Writes a summary, risk areas and a "read these first" list for a pull request from facts the app
already has. One model answer per generation; code confirms every file and line in it. A brief is
made only when the user asks. Requirements and rationale:
[`specs/SPEC-03-pr-brief.md`](../../../../specs/SPEC-03-pr-brief.md).

## Routes

Both are workspace scoped and answer `PrBriefState { brief, outdated, failure }`
(`@devdigest/shared`, `contracts/brief.ts`). Unknown PR or another workspace's PR → 404, bad uuid → 422.

| Route | What it does |
|---|---|
| `GET /pulls/:id/brief` | reads the saved brief from the database; `failure` is always `null` |
| `POST /pulls/:id/brief` (5/min) | generates and answers when it has ended; a parallel request for the same PR gets the same result |

A failed generation is a 200 with `failure` set, not an HTTP error.

## Data flow

```mermaid
flowchart TD
  R["routes.ts<br/>POST /pulls/:id/brief"] -->|"workspace + PR id"| S["service.ts<br/>SingleFlight per PR"]
  S -->|"PR and stored files"| P[("pull_requests · pr_files")]
  S -->|"provider key"| K{"files and key?"}
  K -->|"no"| F["failure, no model call"]
  K -->|"yes"| C["IntentService.factsForBrief<br/>BlastService.get<br/>ProjectContextService.forEnabledAgents"]
  C -->|"BriefFacts"| M["message.domain.ts<br/>at most 8,000 tokens"]
  M -->|"messages"| L["completeStructured<br/>feature model risk_brief"]
  L -->|"BriefAnswer"| A["answer.domain.ts<br/>files, lines, references"]
  A -->|"PrBrief"| B[("pr_brief")]
```

The default of `risk_brief` is `openrouter` / `deepseek/deepseek-v4-flash`; Settings overrides it.
The call uses `maxRetries: 0`, so an invalid answer is not repaired. The provider client may still
send the identical request again after a connection error, timeout, 429 or 5xx.

## What the model gets, and never gets

It gets, each fact inside an `<untrusted>` block (the system text is
`server/src/prompts/brief.system.md`):

- PR title and description;
- linked issues (at most 3, read from GitHub on each generation);
- the saved intent (never derived here);
- the blast radius map: callers per changed symbol, endpoints and crons;
- the changed files as `path (+a -d) lines 3-9, 14`;
- the documents of all enabled agents and their usable skills for the repository, each path once.

It never gets patch text (including the code after `@@`), reviewer findings, or a second attempt.
A caller that is also a changed file is listed without its line, because that line belongs to the
default branch.

## Budget and order of cuts

All messages together are at most 8,000 tokens by the server's token counter
(`BRIEF_TOKEN_LIMIT`). System text, title and intent are never cut. The rest gets room in this order:

1. changed files, ordered core → tests → wiring → docs → boilerplate;
2. blast callers;
3. description;
4. issues;
5. documents.

The first item that does not fit is cut and marked `[truncated]`; everything after it is left out.
Both are recorded in `missing`.

## What code checks in the answer

- **Allowed files** are the changed files and the files with a caller in the map. A file that is
  both counts as a PR file.
- **Known lines** of a PR file are the lines it adds (for a hunk that only removes, the unchanged
  line after or before the removed ones). Of a map file, the caller lines.
- **Risks:** other files are removed, the first three kept, a risk with none is dropped. At most 5,
  high to low severity.
- **Review focus:** an unknown line is moved to the nearest known one; an item whose file is not
  allowed or has no known line is dropped. Duplicates are removed, at most 5 kept.
- **Texts:** control and invisible characters are removed; a file path or line number that cannot be
  confirmed becomes `[unverified reference]`. A line survives only as `path:line` of a PR file.
- **No summary** means no brief (`invalid_answer`).
- `left_out` is set when the model named items and all were dropped.

## Storage and "out of date"

One row per PR in `pr_brief` (`json` holds `PrBrief`); a row that does not match the contract counts
as no brief. `PrBrief` keeps `commit` (the stored head when the generation started), `indexed_sha`
and `missing`. `outdated` is `commit` ≠ `pull_requests.head_sha`; a change of description, intent,
index or documents without a commit does not mark it. A failed generation leaves the saved brief.

## Failure codes

| `failure` | Meaning |
|---|---|
| `no_files` | no changed files are stored (`GET /pulls/:id` stores them) |
| `no_api_key` | no key for the chosen provider |
| `model_timeout` | the call timed out |
| `model_failed` | the call failed |
| `invalid_answer` | wrong shape or no summary |
| `save_failed` | the database refused the brief |
| `internal` | anything else, for example no room for the facts next to system, title and intent |

The reason is not stored.

## Log record

Each generation writes one record, `PR brief generation ended` (`info` for a brief, `warn`
otherwise): `prId`, `result`, `modelCalls` (0 or 1), `provider`, `model`, `inputTokens`, `tokensIn`,
`tokensOut`, `costUsd`, `reason`, `durationMs`. It holds no text of facts, answer or errors.

## Known limits

- A bare file name such as `config.ts`, or a path without an extension, is not checked in model
  texts: it cannot be told from names such as `Node.js`.
- Words like "L2" (as in "L2 cache") read as a line number and are replaced.
- A brief can carry a new commit with older files, and is not marked, when GitHub cannot be reached
  while the page re-reads the PR, or when another tab stored the new head and the open page has not
  read the PR list since.
- After a timeout the provider may still bill the lost answer.
- Only the first 100 changed files of a PR are stored, so only they can be named.
