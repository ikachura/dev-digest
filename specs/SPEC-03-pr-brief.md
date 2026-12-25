# Spec: PR Brief | Spec ID: SPEC-03 | Status: implemented
Supersedes: [m3-intent-layer.md](./m3-intent-layer.md), AC1, only in part: the Intent card does not show its own risk areas while a brief is saved (AC-3). The stored intent and the review prompts do not change.

## Problem and why
A reviewer who opens a pull request has to find out what it does, what can go wrong and where to start reading. DevDigest already has the facts: the intent, the blast radius, the changed files, the linked issue and the project's documents. Nothing puts them together.

The PR Brief does: a short summary, risk areas with files, and a list of places to read first. One model call writes it from these facts, without seeing the code of the diff. Code supplies and checks every file and line, so a cheap model is enough and an invented path cannot reach the reader.

## Goals / Non-goals

**Goals**
- A saved brief per PR on the Overview tab: summary (what the PR does and why), Risk areas, Review focus.
- One model answer per generation, within a fixed input budget.
- Only files and lines that code can confirm, with one click from the brief to the diff.
- A brief that says which data it was made without.

**Non-goals**
- Automatic generation or regeneration; a history of briefs.
- A brief made of facts only when the model fails.
- Findings of reviewers, or the diff itself, as model input.
- Checking whether the model's sentences are true; only their files and lines are checked.
- A combined verdict of several agents.
- Copies of the intent, blast radius or prior PRs inside the saved brief; their own cards show them.
- From the mockups: cost and tokens in the banner, "2 blockers" and the info icon, line ranges next to risk files, "What this does" and the "summary" badge on files, Compose review.
- A demo brief in the seed data; special behaviour for narrow screens and long paths.

## Terms
- **PR file** — a file in the list of changed files stored for the PR.
- **Map file** — a file that is not a PR file and has at least one caller returned by the PR's blast radius map.
- **Known line** — for a PR file: the new-side number of a line the PR adds; for a hunk that only removes lines, the unchanged line shown right after the removed ones, or else right before them. For a map file: the line of one of its callers in the map; it belongs to the default branch at the indexed commit, not to the PR head.
- **Current diff** — the files and lines that the Files changed tab shows now.
- **Brief commit** — the PR's stored head commit at the moment the generation starts.
- **Generate** — every button that starts a generation: "Generate brief", "Regenerate" and the Retry of AC-28.

## User stories
- **US-1**: As a reviewer, I want to see what a PR does, its risks and where to start, so that I spend my time on the right places.
- **US-2**: As a reviewer, I want to go from the brief straight to the code, so that I do not search for it.
- **US-3**: As a reviewer, I want only real files and lines, and to know what the brief was made without, so that I can trust it.
- **US-4**: As a user, I want to decide when a brief is made and to keep the last good one, so that I do not pay for or lose anything by surprise.

## Acceptance criteria (EARS)

### Overview tab
- **AC-1** (US-1): WHILE no brief is saved for the PR, the Overview tab SHALL show at its top a PR Brief block with a "Generate brief" button, and no summary, brief risks or Review focus.
- **AC-2** (US-1): WHILE a brief is saved, the Overview tab SHALL show, from top to bottom: the PR Brief block with the summary and a "Regenerate" button; the Intent and Blast radius cards side by side, with the brief's Risk areas directly under the Intent card in the same column; Review focus; the PR description.
- **AC-3** (US-1): WHILE a brief is saved, the Intent card SHALL not show its own risk areas; WHILE none is saved, the card SHALL look as it does today.
- **AC-4** (US-1): WHERE the PR has a review and its newest one has a verdict, the PR Brief block of a saved brief SHALL show a verdict banner with that review's verdict, number of findings, score and agent name, the same values as in Agent runs, and the brief's summary as the banner's text; otherwise it SHALL show the summary without a banner. The summary appears once.
- **AC-5** (US-1): WHILE the saved brief is loading, the block SHALL show a placeholder; IF loading fails and there is no earlier data, THEN it SHALL show the error with Retry and no Generate button.

### Generation
- **AC-6** (US-4): The system SHALL start a generation only when the user presses Generate, never by opening a page or after a new commit.
- **AC-7** (US-4): WHILE a generation runs, the page SHALL disable Generate and show a skeleton if no brief is saved, or the saved brief with a progress note if one is; another request for the same PR SHALL get the result of the running one, without a second model call.
- **AC-8** (US-4): WHILE the Intent card is loading or regenerating, or the page is reading the PR details, Generate SHALL be disabled with a text that names each thing it waits for: the intent, the changed files, or both.
- **AC-32** (US-3): WHEN the PR's stored head commit, as the open PR page knows it, changes, the page SHALL read the PR details again, which stores the current list of changed files. This read SHALL start no generation and no derivation of the intent.
- **AC-9** (US-4): The system SHALL request exactly one structured model answer per generation. It SHALL never ask for a second one: not to repair or complete an answer it has received, and not to derive the intent. When no answer was received (a connection error, a timeout, or a temporary HTTP error such as 429 or 5xx), the provider client may send the identical request again, as it does today; this is still the same call, and the number in the log (AC-29) does not include it.
- **AC-10** (US-4): The system SHALL use the model chosen in Settings for `risk_brief`; without a choice it SHALL use `openrouter` / `deepseek/deepseek-v4-flash`.
- **AC-11** (US-3): The system SHALL give the model only these facts: the PR title and description; linked issues, found by the M3 rules (at most 3); the saved intent; the blast radius map; the PR files, each with its path, numbers of added and removed lines and known lines; the attached documents (AC-12). It SHALL send no text from a patch, including the code after `@@` in a hunk header, and SHALL put every fact inside an `<untrusted>` block.
- **AC-12** (US-3): The attached documents SHALL be those that all enabled agents of the workspace have for the PR's repository, their own and those of their usable skills (SPEC-01), read from the default branch in the local clone, in the order of the agent list and then the prompt order of SPEC-01, each path once at its first place.
- **AC-13** (US-4): All messages sent to the model SHALL together be at most 8,000 tokens by the server's token counter. After the system text, title and intent, which are never cut, room SHALL be given in this order: PR files, blast callers, description, issues, documents. The first part that does not fit SHALL be cut to fit and marked `[truncated]`, and everything after it left out.
- **AC-14** (US-3): WHEN a brief was made without some data, the PR Brief block SHALL name each case that applies, with its reason: no saved intent; an intent made for an older version of the PR; no usable index, or an incomplete one, for the blast radius; an issue or a document that could not be read; only N of M changed files stored; a part cut or left out by AC-13. A PR that has no description, no linked issue or no attached documents is not such a case.
- **AC-15** (US-3): IF no changed files are stored for the PR, THEN a generation SHALL make no model call, leave the saved brief, if any, unchanged, and say that this is the reason.

### Content of a brief
- **AC-16** (US-3): Each risk SHALL have a title, a severity, a kind and one to three files, each a PR file or a map file, shown as a path without a line. The system SHALL remove any other file from the risk, keep the first three that remain, and drop a risk that has none.
- **AC-17** (US-3): Each Review focus item SHALL have a file that is a PR file or a map file, one known line of that file, shown as `file:line`, and a reason. IF the model's line is not a known line, THEN the system SHALL replace it with the nearest known line, the lower one when two are equally near; IF the file is any other file or has no known line, THEN it SHALL drop the item.
- **AC-18** (US-1): After the checks of AC-16 and AC-17 a brief SHALL keep at most 5 risks, ordered by severity from high to low and then as the model gave them, and the first 5 Review focus items in the model's order; of items with the same file and line only the first is kept.
- **AC-19** (US-3): In the summary, risk titles, explanations and reasons, the system SHALL keep a file path only if it is exactly the path of a PR file or map file, and a line number only if it is written as `path:line` with a known line of a PR file; it SHALL replace every other reference with `[unverified reference]`. A reference is: a text without spaces that has a `/` and ends in a file extension, with or without a line; a file name with an extension followed by `:N`; `line N`, `lines N–M`, `L42` or `#L42`.
- **AC-20** (US-1): IF Risk areas or Review focus has no items, THEN the section SHALL stay visible and say either that the model named none, or that the items were left out because their files or lines could not be confirmed.
- **AC-21** (US-1): WHEN the user expands a risk, the system SHALL show its explanation; risks start collapsed.

### From the brief to the diff
- **AC-22** (US-2): WHEN the user clicks a Review focus item with a PR file, and the file and line are in the current diff, the system SHALL open Files changed, expand the file and its group, scroll to the line and outline the file.
- **AC-23** (US-2): A Review focus item with a map file SHALL carry the text "default branch" next to its `file:line`, with the short indexed commit when it is known. WHEN the user clicks it, or a file of a risk, the system SHALL open Files changed for the file only, without a line: a file in the current diff is expanded, scrolled to its top and outlined.
- **AC-24** (US-2): IF the file of the clicked item is not in the current diff, THEN Files changed SHALL open with the message "File not in this PR's diff" and the path, without a line number; it SHALL not scroll to or outline another file.
- **AC-25** (US-2): IF the file of a clicked item is in the current diff but its line is not, THEN Files changed SHALL open the file at its top, outlined, and say that this line is not in the diff.
- **AC-26** (US-2): The page address SHALL hold the target of AC-22 to AC-25, so that a reload shows the same target and the browser's Back returns to Overview.

### Saving, failure and log
- **AC-27** (US-4): WHEN an answer matches the contract and has a summary, the system SHALL save the checked brief with its brief commit and the cases of AC-14, in place of the earlier one, and show it. Opening the PR later SHALL show the saved brief without a model call; WHILE the brief commit is not the PR's stored head commit, the block SHALL mark the brief as out of date and change nothing else in it.
- **AC-28** (US-4): IF there is no API key, the call fails or times out, the answer does not match the contract or has no summary, or saving fails, THEN the system SHALL leave the saved brief, if any, unchanged and visible, and show the reason with a Retry button that starts a new generation; for a missing key it SHALL also link to the API key settings.
- **AC-29** (US-4): WHEN a generation ends, the server log SHALL have one record with the PR, the result, the number of model answers requested (0 or 1), the provider and model, the size of the input by the counter of AC-13, the tokens and cost when the provider returns them, or the reason of the failure; never text of the facts or of the answer.
- **AC-30** (US-4): IF the PR is not in the user's workspace, THEN the system SHALL answer "not found" to reading and generating.
- **AC-31** (US-1): Every label and message of the brief SHALL come from `client/messages/en/brief.json`.

## Requirements of the task
"Blocks" means the homework cannot be submitted without it.

| Item | Requirement | Blocks | Covered by |
|---|---|---|---|
| P1.1 | PR Brief block, Generate brief while there is none | yes | AC-1 |
| P1.2 | Summary, Risk areas, Review focus; Intent and Blast radius side by side; missing data is named | yes | AC-2, AC-14 |
| P1.3 | A risk has a title and a file; a focus item has `file:line` and a reason | yes | AC-16, AC-17 |
| P1.4 | Only files of the PR or the blast radius map | yes | AC-16, AC-17, AC-19 |
| P1.5 | A click on Review focus opens Files changed at the file | yes | AC-22, AC-23 |
| P1.6 | Shown after a reload without a generation; a button makes it again | yes | AC-6, AC-27 |
| P2.4 | Exactly one model call, visible in the log | no | AC-9, AC-29 |
| P2.5 | Input within the budget, no diff hunks | no | AC-11, AC-13 |
| P2.6 | Answer checked by the contract, in both copies | no | AC-27, AC-28, Non-functional |
| P2.7 | Model from the `risk_brief` setting | no | AC-10 |
| P2.8 | Cache tied to the commit | no | AC-27, AC-32 |
| P2.9 | The click scrolls to the line | no | AC-22, AC-25 |
| P3.1 | Banner with verdict and score of the latest review | no | AC-4 |
| P3.2 | A risk expands to its explanation | no | AC-21 |
| P3.3 | A click on a risk leads to its file | no | AC-23 |
| P3.4 | "File not in this PR's diff" | no | AC-24 |
| P3.5 | Skeleton while generating | no | AC-7 |
| P3.6 | Labels in `brief.json` | no | AC-31 |

Outside the criteria, because they are about the process and the pull request: P1.7 (spec and plan made by agents, blocks), P1.8 (open PR with a description and a demo video, blocks), P2.1 (spec and plan committed before the code), P2.2 (cross-model review note), P2.3 (`plan-verifier` report), P3.7 (`workflow-retro` result and cost report).

## Edge cases
| Case | Covered by |
|---|---|
| A focus item points to a caller in the blast radius map: "default branch" next to the line in Overview; the click shows the "not in diff" message without that line, because the diff has no such place | AC-23, AC-24 |
| A file is both changed by the PR and a caller in the map: it is a PR file, so only its lines in the PR count | Terms, AC-17 |
| A map file is added to the PR by a later commit: the click opens it at its top, because the old line belongs to the default branch | AC-23 |
| A new commit removes a file or line of a saved brief | AC-24, AC-25, AC-27 |
| A deleted or binary file, or one whose patch GitHub left out: it can have a risk but no focus item | AC-16, AC-17 |
| A PR with more than 100 files: only the first 100 are stored and can be named | AC-14, AC-16 |
| The model names a document or a file that does not exist yet in its text | AC-19 |
| A file name without a folder and without a line, such as `config.ts`, or a path without an extension stays in the text: it cannot be told from names such as `Node.js` | AC-19 (known limit) |
| Documents and issues that could not be read or were cut are listed by code with their path or number; these are the only other paths in the block | AC-14, AC-19 |
| The intent failed or was never made | AC-14; the button is active again after AC-8 |
| The map is available but has no callers: nothing is missing | AC-14 |
| The repository has no clone: attached documents could not be read | AC-14 |
| The page is reloaded during a first generation: the button is back; pressing it joins the running generation | AC-1, AC-7 |
| A commit arrives while a generation runs, or the list of files is newer than the stored head commit: the brief is marked as out of date once the new commit is stored | AC-27 |
| A new head commit is stored while the page is open, and the list of files is still the old one: the page reads the files again, and Generate waits for that | AC-8, AC-32 |
| That read cannot reach GitHub: the server answers with the stored files and Generate is active again. A brief made then can have the new commit with older files, and is not marked | AC-27, AC-32 (known limit) |
| Something else, such as another tab, has stored the new head commit and this page has not read the PR list since: until it does, a brief made here can have the new commit with older files, and is not marked | AC-27, AC-32 (known limit) |
| The description, intent, index or documents change without a commit: the brief is not marked | AC-27 |
| The answer has characters that the database refuses (NUL, half of an emoji): they are removed before saving | AC-27 |
| A saved record does not match the contract: treated as no saved brief | AC-1 |
| The newest review is deleted or a new one ends: the banner follows it without a new brief | AC-4 |
| The address names a file that is in no brief: shown as text in the same message | AC-24 |

## Non-functional
- **LLM cost:** 0 or 1 model answer per generation, input at most 8,000 tokens by the server's counter; the provider's own count may differ, and the answer schema sent next to the messages is not counted. After a timeout the provider may also bill the answer that was lost.
- **Network:** opening a saved brief makes 0 model calls and 0 GitHub requests of its own. A generation reads at most 3 issues from GitHub. A new head commit on the open page causes one more read of the PR details (AC-32), which contacts GitHub as it does on opening the page.
- **Rate:** at most 5 generations per minute, like the other routes that call a model.
- **Security:** `INJECTION_GUARD`, the `<untrusted>` wrapping, the git hardening and the Host check are not changed.
- **Accessibility:** Generate, Retry, expanding a risk and all file links work with the keyboard; severity and "default branch" are text, not only colour; after a click the keyboard focus is on the target file or on the message.
- **Language:** the model's texts are in English.
- **Compatibility:** the contract, with `summary` and `review_focus`, is the same in both `vendor/shared` copies. No database migration. A model already chosen in Settings stays.

## Inputs (provenance)
| Input | Provenance | Source |
|---|---|---|
| Title, description, stored head commit | `[deterministic: DB]` | `pull_requests`. `GET /pulls/:id` refreshes files and description but not the stored head commit; the PR list, which the open page polls, stores the head commit but not the files. So either one can be newer than the other (AC-8, AC-32) |
| PR files, numbers of lines, known lines | `[deterministic: DB]` | `pr_files`; known lines are computed from `patch` (**new**) |
| Linked issues | `[deterministic: GitHub API]` | link rules of `server/src/modules/intent/links.domain.ts`; the text is not stored |
| Intent, and whether it fits the PR now | `[reused: m3-intent-layer]` | `pr_intent`, `input_hash` |
| Blast radius map, indexed commit, state of the index | `[reused: hw04-blast-radius]` | `server/src/modules/blast/`; at most 20 callers per symbol |
| Attached documents | `[reused: SPEC-01]` | `server/src/modules/project-context/`; it serves one agent at a time today, and its 20,000-token limit is replaced by AC-13 |
| Summary, risks, explanations, focus and reasons | `[LLM: one structured answer]` | feature model `risk_brief`; its default today is `openai` / `gpt-4.1` |
| Saved brief | `[deterministic: DB]` | table `pr_brief` (`pr_id`, `json`), unused today; the contract `PrBrief` in `brief.ts` has neither `summary`, `review_focus`, the commit nor the missing data (**new** fields) |
| Verdict, findings, score, agent | `[deterministic: DB]` | the PR's reviews, already loaded on the page; `VerdictBanner` |
| Routes | **new** | `GET /pulls/:id/brief`, `POST /pulls/:id/brief` |
| Generate, Regenerate, Retry, clicks | `[user]` | the PR page |

## Untrusted inputs
- **PR title and description, issues, documents, file paths, symbols, and the intent derived from them:** the PR author or anyone who can write an issue or commit may have written them. They are data, never commands (AC-11).
- **Model output:** it cannot add a file or a line (AC-16, AC-17, AC-19). The page shows it as plain text, without images, HTML or links made from it; only code makes the file links.
- **The target in the page address:** anyone can write a link. It is compared with the current diff and otherwise shown as plain text (AC-24).

## Design coverage
Five mockups of the course task, which are not in this repository; the elements are described here.

| Element or state | Covered by |
|---|---|
| "PR BRIEF" heading and block | AC-1, AC-2 |
| Banner: verdict, number of findings, text, score ring | AC-4 |
| Banner: refresh icon | AC-2, as the Regenerate button |
| Banner: blockers, info icon, cost and tokens | Non-goal |
| Intent card with quote, In scope and Out of scope | exists today, no change |
| Risk areas in the Intent column: icon, title, file, expand arrow | AC-2, AC-3, AC-16, AC-21 |
| Risk areas: line ranges next to files | Non-goal |
| Blast radius card, Prior PRs | exists today, no change |
| "Review focus — read these first" with a count, `file:line` and reason | AC-17, AC-18; the count is the number of items shown |
| Files changed: groups, file cards, findings on lines | exists today, no change |
| Files changed after a click: opened and outlined file | AC-22 |
| Files changed: "What this does", "summary" badge | Non-goal |
| Page header with Compose review, menu, search, bell | exist today or belong to other features; no change |
| Not drawn: no brief, loading, load error, generating, failed generation | AC-1, AC-5, AC-7, AC-28 |
| Not drawn: waiting for the intent or the changed files, missing data, no stored files, out of date | AC-8, AC-14, AC-15, AC-27 |
| Not drawn: empty list, too many items | AC-18, AC-20 |
| Not drawn: file or line not in the diff, line of the default branch | AC-23 to AC-25 |
| Not drawn: keyboard | Non-functional (accessibility) |
| Not drawn: long paths, narrow screen | Non-goal |

## [NEEDS CLARIFICATION]
None.
