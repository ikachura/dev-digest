# Spec: Onboarding Generator | Spec ID: SPEC-02 | Status: implemented
Supersedes: —

## Problem and why
A developer who opens an unfamiliar repository does not know what it is made of, where work enters it, how to start it, which files to read first and what to do first. DevDigest already has most of these facts in its code index, but shows them nowhere.

This feature turns the facts into a saved five-part tour. Code collects the facts and picks every file and command; one model call explains them.

## Goals / Non-goals

**Goals**
- One tour per repository with five sections: Architecture overview, Critical paths, How to run locally, Guided reading path, First tasks.
- Files, order and commands come from code, never from the model.
- One model answer per generation, with its cost in the server log.
- An honest result when the index or the model is not available.

**Non-goals**
- From the design: Share link, collapsing cards, highlighting the current section in the table of contents.
- `hotness` in the ranking, a deeper clone, a higher file limit or more languages in the index.
- Automatic generation or regeneration; a history of tours.
- Tokens and cost on the page.
- Commands taken from the README or written by the model.
- Checking the meaning of the model's sentences; they are marked as written by AI instead.
- Special behaviour for narrow screens and long paths.
- Writing the tour into the repository folder.

## Terms
- **Full tour** — a tour with the model's texts.
- **Skeleton** — the same five sections built from facts only, without model text or diagram.
- **Source files** — files of the local clone with an extension the index supports (JS/TS), outside the folders it excludes.
- **Usable index** — indexing is switched on and the index state is `full` or `partial`. Never built, `degraded`, `failed` or switched off is not usable.
- **Tour commit** — the indexed commit at the moment the tour was generated.
- **Rank order** — `file_rank.rank`, highest first; equal ranks by file path.

## User stories
- **US-1**: As a developer new to a repository, I want a short tour of it, so that I know what to read, run and do first.
- **US-2**: As a user, I want to decide when a tour is generated and to keep the last good one, so that I do not pay for or lose anything by surprise.
- **US-3**: As a user, I want to see what is fact, what is AI text and what is missing, so that I can trust the tour.

## Acceptance criteria (EARS)

### Page
- **AC-1** (US-1): The WORKSPACE menu SHALL have an "Onboarding Tour" entry that opens `/repos/:repoId/onboarding` (**new**) of the active repository and is highlighted only there; `/onboarding` stays the "add repository" screen.
- **AC-2** (US-1): WHEN a tour is saved, the page SHALL show the repository name, the time of generation, the number of files in the index it was made from (if it used one), the five sections in the order of the Goals, and a table of contents whose links move to each section.
- **AC-3** (US-2): WHILE no tour is saved, the page SHALL show a Generate button (except in the cases of AC-6), and the system SHALL start a generation only when the user presses Generate or Regenerate.
- **AC-4** (US-1): The page SHALL have loading, load error with Retry, and unknown repository states.
- **AC-5** (US-1): IF the repository is not in the user's workspace, THEN the system SHALL answer "not found" to reading and generating.

### Generation
AC-6 to AC-8 are checked in this order; the first match decides.

- **AC-6** (US-3): IF the repository has no local clone, or the clone has no source files, THEN the system SHALL make no model call, save nothing and say which of the two is the reason; WHILE no tour is saved, this message replaces the Generate button.
- **AC-7** (US-3): IF the index is not usable, THEN the system SHALL make no model call and produce a skeleton that names the reason, uses facts from the clone only and has no tour commit.
- **AC-8** (US-1): WHEN a generation starts with a usable index, the system SHALL request exactly one structured model answer for all model texts and the diagram, and never ask the model to repair or repeat it.
- **AC-9** (US-3): IF there is no API key, the call fails or times out, or the answer does not match the schema, THEN the system SHALL produce a skeleton that names the reason.
- **AC-10** (US-2): WHEN a generation produces a full tour, or produces a skeleton while no full tour is saved, the system SHALL save it in place of the earlier one.
- **AC-11** (US-2): IF a generation does not produce a full tour while a full tour is saved, THEN the system SHALL keep the saved tour unchanged and visible and show the reason as an error.
- **AC-12** (US-2): WHILE a generation runs, the page SHALL show progress, disable the button and keep the saved tour visible; another request for the same repository SHALL get the result of the running one, without a second model call.
- **AC-13** (US-2): WHILE the index is usable and its commit is known and is not the tour commit (or the tour has none), the page SHALL show a hint that the tour can be out of date and offer Regenerate.
- **AC-14** (US-3): IF a tour is made from a usable index that covers fewer files than there are source files, or whose state is `partial`, THEN the tour SHALL show a warning "N of M files" with each reason that applies: over the 5,000-file limit, files over 400 KB, or an incomplete index run.

### Sections
- **AC-15** (US-1): Architecture overview SHALL show, in a full tour, the model's text about what the project is and how its parts connect, with a diagram; in a skeleton, the dependencies from the root `package.json`, the top-level folders and, when an index was used, the number of routes.
- **AC-16** (US-3): IF the model's diagram is missing or invalid, THEN the page SHALL show the overview without it.
- **AC-17** (US-1): Critical paths SHALL list at most 5 non-test files: first the files with HTTP routes or cron jobs in rank order, then, if there are fewer than 5, files from the existing import chains (`getCriticalPaths`) in chain order, each file once.
- **AC-18** (US-1): How to run locally SHALL list, in this order and only when its file exists in the repository root: the install command (`package.json`; pnpm, yarn or npm by the lock file, npm without one), `cp .env.example .env`, `docker compose up -d` (a compose file), and the run command for the `dev` script, or `start` if there is no `dev`.
- **AC-19** (US-1): WHEN the user presses the copy button of a command, the system SHALL copy exactly that command and confirm it, or show an error if copying fails.
- **AC-20** (US-1): Guided reading path SHALL list, numbered, the first 8 files in rank order, without tests, configuration, type declarations and migrations.
- **AC-21** (US-1): First tasks SHALL list at most 3 tasks, one per file, found among the first 50 files selected as in AC-20: first files with a `TODO` or `FIXME` comment, then files that declare a function or class and are imported by no test file; both groups in rank order.
- **AC-22** (US-3): The system SHALL show only files that code picked and that exist in the clone, and drop any model text about another path; the rest of the tour stays.
- **AC-23** (US-3): Each listed file SHALL show the model's explanation; without one (a skeleton, or a file the model left out) it SHALL show the fact found by code: the routes, cron jobs or import chain, the comment text, or the missing test. A file in Guided reading path then shows only its path.
- **AC-24** (US-3): IF a section has no items, THEN it SHALL say why: nothing was found, or the index data is missing.
- **AC-25** (US-1): WHEN the user presses Open in Critical paths, or a file path in Guided reading path or First tasks, the system SHALL open that file on GitHub at the tour commit in a new tab; a tour without a commit has no Open buttons and no file links.
- **AC-26** (US-3): The page SHALL mark every section that has model text as written by AI, and a skeleton as made without AI.

### Safety and log
- **AC-27** (US-3): The system SHALL send repository text to the model only inside `<untrusted>` blocks, and of the README only the first 8,000 characters; IF the README is missing or unreadable, THEN the generation SHALL continue without it.
- **AC-28** (US-3): The page SHALL show model and repository text without loading images, running HTML or making links from URLs inside it.
- **AC-29** (US-2): WHEN a generation ends, the server log SHALL have one record with the repository, the result, the number of model answers requested (0 or 1), the model, and the tokens and cost when the provider code returns them, or the reason of the failure; never the text of files or of the answer.

## Edge cases
| Case | Covered by |
|---|---|
| No source files and also an index that is not usable: the "no source files" message wins, no skeleton | AC-6 |
| The clone or its source files disappear after a tour was saved: the tour, or skeleton, stays; Regenerate shows the reason | AC-6, AC-11 |
| Generate is pressed before the first index run ends: a skeleton now, a hint when the index is ready | AC-7, AC-10, AC-13 |
| A skeleton is saved and the next generation fails too: the new skeleton replaces it | AC-10 |
| A full tour is saved, the index is now `failed`, the user presses Regenerate: no model call, the full tour stays | AC-7, AC-11 |
| A repository above 5,000 files whose index state is still `full` | AC-14 |
| The index run stopped before ranking: the model is still called, the sections without data say why | AC-8, AC-14, AC-24 |
| A library without routes or cron jobs: Critical paths come from import chains and may repeat the reading path | AC-17 |
| The clone is newer than the index and a picked file is gone | AC-22 |
| No `package.json` in the root (a monorepo): only the commands that can be proved, or an empty section | AC-18, AC-24 |
| The connection breaks after a network error: the provider library may send the same request again; no second answer is asked for | AC-8 |

## Non-functional
- **LLM cost:** 0 or 1 model answer per generation (AC-6 to AC-8); the model input is at most 32,000 characters, the same limit as the Intent layer.
- **Reading:** opening a saved tour makes 0 model calls and 0 GitHub requests.
- **Security:** `INJECTION_GUARD`, the `<untrusted>` wrapping, the git hardening and the Host check are not changed.
- **Accessibility:** the table of contents, Open and copy buttons work with the keyboard, and the Open and copy buttons name their file or command for screen readers.
- **Language:** the model's texts are in English.
- **Compatibility:** the contract is the same in both `vendor/shared` copies.

## Inputs (provenance)
| Input | Provenance | Source |
|---|---|---|
| Index state, commit | `[deterministic: DB]` | `getIndexState` |
| Files in the index (N), source files (M) | `[deterministic: DB and clone]` | N from the ranked files, M from the clone. The stored `filesIndexed` cannot be N: an incremental run adds changed files to it again and drops the totals from `stats` |
| Rank order | `[deterministic: DB]` | `file_rank`, `getTopFilesByRank`; rank = PageRank, `hotness` is always 0 |
| Import chains, importers of a file | `[deterministic: DB]` | `getCriticalPaths`, `file_edges` |
| Routes and cron jobs of the whole repository | `[deterministic: DB]` | `file_facts`; the facade has no such read yet (**new**). The rows need the same cleaning as in `server/src/modules/blast/blast.domain.ts` |
| Symbols and repo map | `[deterministic: DB]` | `getSymbolsInFiles`, `getRepoMap` |
| Dependencies, scripts, lock, env and compose files, top-level folders, TODO comments | `[deterministic: files of the local clone]` | path-safe read, `server/src/platform/contained-read.ts` |
| README beginning | `[deterministic: file of the local clone]` | used only for the overview text |
| Overview, diagram, explanations, wording of tasks | `[LLM: one structured answer]` | feature model `onboarding` |
| Saved tour | `[deterministic: DB]` | table `onboarding`; the `Onboarding` contract lacks the status, reason, commit, commands and counts (**new** fields) |
| Diagram display | `[deterministic: code]` | `client/src/components/mermaid-diagram/` |
| Old section lists to replace | `[deterministic: code]` | `client/messages/en/onboarding.json`, `server/src/prompts/onboarding.system.md` |
| Generate, Regenerate | `[user]` | the page |

## Untrusted inputs
- **README, `package.json`, file paths, routes, symbols, TODO comments:** anyone who can commit to the repository can write them. They are data, never commands (AC-27, AC-28).
- **Commands:** a user may paste them into a terminal, so they are fixed strings chosen by code; the only choice taken from the repository is which files and which of the two scripts exist (AC-18).
- **Model output:** it cannot add a file (AC-22), a command (AC-18), an image or a link (AC-28). Its sentences are not checked, so they are marked (AC-26).

## Design coverage
Designs: `demo-video/l05/design/onboarding-1-top.jpg`, `onboarding-2-bottom.jpg` (git-ignored).

| Element or state | Covered by |
|---|---|
| "Onboarding Tour" menu entry, breadcrumb | AC-1 |
| Title with the repository name; "Generated from index of N files · last refreshed" | AC-2 |
| Regenerate | AC-3, AC-10 to AC-13 |
| Share link | Non-goal |
| "On this page" with five links | AC-2 |
| Highlight of the current section | Non-goal |
| Card icons and titles | AC-2 |
| Collapse arrows | Non-goal |
| Overview text and diagram | AC-15, AC-16 |
| Critical paths: file, explanation, Open | AC-17, AC-23, AC-25 |
| Run commands: number, text, copy | AC-18, AC-19; comments such as "# add keys" are not shown |
| Reading path: number, file, explanation | AC-20, AC-23; the order is by rank, not as drawn |
| First tasks (only a title in the design) | AC-21, AC-23 |
| Search, bell, avatar, repository switcher, other menu entries | exist today or belong to other features; no change |
| Not drawn: no tour, loading, generating, load error | AC-3, AC-4, AC-12 |
| Not drawn: no clone, no source files, skeleton, partial index, out of date, failed regeneration | AC-6, AC-7, AC-9, AC-11, AC-13, AC-14 |
| Not drawn: empty section, too many items | AC-24; limits in AC-17, AC-20, AC-21 |
| Not drawn: keyboard | Non-functional (accessibility) |
| Not drawn: long paths, narrow screen | Non-goal |

## [NEEDS CLARIFICATION]
None.
