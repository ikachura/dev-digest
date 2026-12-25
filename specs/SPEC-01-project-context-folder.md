# Spec: Project Context Folder | Spec ID: SPEC-01 | Status: implemented
Supersedes: [m3-intent-layer.md](./m3-intent-layer.md), decision D15, only in part: the `specs` prompt slot and the trace's `specs_read` no longer hold PR-linked sources alone. How M3 finds, reads and limits those sources does not change.

## Problem and why
A reviewer agent knows the diff, its skills and what the PR author linked. It does not know the rules the team wrote down in the repository, such as "module `api/` does not import `db/` directly", so it cannot flag a change that breaks them.

This feature lets the user attach markdown documents of a repository to agents and skills. The chosen documents go into the review prompt as untrusted data, and the run trace shows which ones were read and how large they were. The user can then see whether a document changes the review.

## Goals / Non-goals

**Goals**
- Find `.md` documents in the `specs/`, `docs/` and `insights/` folders of a repository, at any depth.
- Attach, detach and order documents by hand, in the agent editor and in the skill editor.
- Use the attached documents in every review of a PR of the same repository, without an extra LLM call.
- Show in the trace what was read, its size in tokens, what was cut and what was skipped.
- Browse the documents of a repository on a read-only page.

**Non-goals**
- Choosing documents automatically by PR content (a separate, later feature).
- Editing, creating or uploading documents; the "Edit" mode, `+`, folder and upload icons of design 1.
- The Coverage ring, chunk counts, embeddings and the `.devdigest/specs/` folder of design 1.
- A settings screen for the search folders.
- A new agent or skill version when attachments change.
- Blocking a document because of suspicious instructions.
- Rejected UX proposals: the origin of each document in the trace, a "this PR changes the document" mark, a document count on the agent card.
- Shown in the designs, not part of this feature: the Evals, Stats and CI tabs, "Run on evals", "Run Review" in the agent header, the "Skills loaded" row in the trace, and the other menu entries that do not exist yet (Onboarding Tour, Eval Dashboard, Memory, Multi-Agent Review, Agent Performance, CI Runs).
- The Onboarding Generator.

## Terms
- **Document** — an `.md` file of the repository's default branch, as stored in the local clone, that matches the search rule (AC-1).
- **Attachment** — a link from an agent or a skill to one repository and one document path. It stores no text.
- **Inherited document** — a document attached to a skill, seen from an agent that uses the skill.
- **Usable skill** — a skill that is linked to the agent, enabled, and not flagged by the skill injection check. Only these skills are sent to the model today.
- **PR-linked source** — an issue or document that the PR description links to (M3).
- **Context limit** — 20,000 tokens of attached document text per prompt.

## User stories
- **US-1**: As a user, I want DevDigest to find the documents in my repository, so that I do not have to copy or upload them.
- **US-2**: As a user, I want to attach documents to an agent and put them in order, so that its reviews follow my project's rules.
- **US-3**: As a user, I want to attach documents to a skill, so that every agent that uses the skill gets them.
- **US-4**: As a user, I want reviews to use the attached documents as untrusted data, so that a broken rule is reported and a document cannot take over the reviewer.
- **US-5**: As a user, I want the trace to show what was read, so that I can tell whether a document reached the model and what it cost.
- **US-6**: As a user, I want to browse the documents of a repository and refresh them, so that I know what I can attach and how fresh it is.

## Acceptance criteria (EARS)

### Finding documents
- **AC-1** (US-1): The system SHALL list as documents the files of the local clone that match `**/{specs,docs,insights}/**/*.md`, at any depth, including these folders at the repository root.
- **AC-2** (US-1): WHERE the server's search-folder environment variable (**new**) is set to a comma-separated list of folder names, the system SHALL use these names instead of `specs`, `docs` and `insights`.
- **AC-3** (US-1): The system SHALL leave out files inside `node_modules`, `dist`, `build`, `coverage`, `.next`, `out`, `vendor` and `.git`.
- **AC-4** (US-1): The system SHALL never list or read a file whose real path is outside the clone.
- **AC-5** (US-1): The system SHALL give each document a type equal to the search folder nearest to the file (`docs/specs/a.md` → `specs`).
- **AC-6** (US-1): IF a repository has more than 500 documents, THEN the system SHALL list the first 500 by path and show how many are hidden.
- **AC-7** (US-1): IF a file is larger than 256 KB, THEN the system SHALL show it in every list with a "too large" mark, with attaching disabled, and never show its content.
- **AC-8** (US-1): The system SHALL list and read documents only of repositories in the user's workspace, and answer "not found" for any other repository.

### Context tab of the agent
- **AC-9** (US-2): The agent editor SHALL have a Context tab that shows the documents and attachments of the active repository.
- **AC-10** (US-2): The tab SHALL show for each document a checkbox, the file name, its folder, a type badge and, unless the file is too large (AC-7), a Preview button.
- **AC-11** (US-2): The tab SHALL list the agent's own attached documents first in their saved order, then inherited documents, then the rest by path.
- **AC-12** (US-2): The tab SHALL show the counter "N of M attached", where N is the number of the agent's own attachments in this repository and M is the number of documents found, plus own attachments whose file is not found.
- **AC-13** (US-2): WHEN the user ticks a document, the system SHALL attach it as the last of the agent's own documents.
- **AC-14** (US-2): WHEN the user unticks a document, the system SHALL detach it.
- **AC-15** (US-2): WHEN the user moves an attached document by dragging its handle or with the arrow keys on the handle, the system SHALL save the new order.
- **AC-16** (US-2): WHILE a filter is entered, the tab SHALL show only documents whose path contains the entered text, ignoring case.
- **AC-17** (US-2): WHILE a filter is entered, the tab SHALL disable reordering and keep the checkboxes working.
- **AC-18** (US-2): WHEN the user presses Preview, the system SHALL show the document rendered as markdown, over the tab, without loading its images.
- **AC-19** (US-2, US-3): WHEN an attachment or the order changes, the system SHALL save it at once, without a Save button and without a new agent or skill version.
- **AC-20** (US-2, US-3): IF saving fails, THEN the system SHALL return the list to the last saved state and show an error message.
- **AC-21** (US-3): The agent's Context tab SHALL show each inherited document as a read-only row marked "via skill <name>", for usable skills only.
- **AC-22** (US-2, US-3): IF a document is both attached to the agent and inherited, or inherited from several skills, THEN the tab SHALL count it once and show one attached or inherited row for it, at its first place in the prompt order of AC-34. A document that is only inherited also keeps its unticked row in the rest of the list, so that the user can attach it to the agent directly.
- **AC-23** (US-2): The tab SHALL show "≈ N tokens", the total size of the agent's own and inherited documents, each counted once and at full size.
- **AC-24** (US-2): IF that total is above the context limit, THEN the tab SHALL warn before any run and name the documents that will be cut or skipped.

### Context tab of the skill
- **AC-25** (US-3): The skill editor SHALL have a Context tab titled "Project context to use", with the counter "N attached" and the text "Any agent using this skill inherits these documents."
- **AC-26** (US-3): The skill's Context tab SHALL list, attach, detach, reorder, filter, preview and total its own documents, and warn about the limit, by the same rules as AC-10, AC-11, AC-13 to AC-18, AC-23 and AC-24, without inherited rows.
- **AC-27** (US-3): The skill's Context tab SHALL show a "Serializes as" block with the heading `## Project context`, the attached paths in order, and a note that the text of the files is added at run time.
- **AC-28** (US-3): WHILE the skill editor has unsaved edits in Config, a change in the Context tab SHALL save without saving or dropping those edits.

### States of both tabs
- **AC-29** (US-2, US-3): WHILE documents are loading, the tab SHALL show placeholder rows.
- **AC-30** (US-2, US-3): IF loading fails and there is no earlier data, THEN the tab SHALL show the error with a Retry button.
- **AC-31** (US-2, US-3): IF there is no active repository, the repository has no local clone, no document was found, or the filter matches nothing, THEN the tab SHALL show a separate message for that case; "no document" names the search folders.
- **AC-32** (US-2, US-3): IF an attached file is missing, no longer matches the search rule or has become too large, THEN the tab SHALL keep its row with a "not found" or "too large" mark, without Preview, and allow detaching it.
- **AC-33** (US-4): IF a document's text triggers the injection rules used for skills, THEN the system SHALL mark it with a warning in its row and in its preview, and still allow attaching it.

### Using documents in a review
- **AC-34** (US-4): WHEN a review runs, the system SHALL build `## Project context` in this order: the agent's own documents, the documents of its usable skills in skill order, then PR-linked sources.
- **AC-35** (US-4): WHEN a review runs, the system SHALL use only attachments whose repository is the PR's repository.
- **AC-36** (US-4): WHEN a path comes up more than once in that order, the system SHALL include it once, at its first place; a PR-linked version of an already included document is left out.
- **AC-37** (US-4): WHEN a review runs, the system SHALL read attached documents from the default branch in the local clone, never from the PR head, and make no network request for them.
- **AC-38** (US-4): The system SHALL put each attached document, together with its path, in its own `<untrusted>` block, with `INJECTION_GUARD` and the wrapping rules unchanged.
- **AC-39** (US-4): WHEN the prompt has at least one attached document, the system SHALL put a short trusted explanation before the attached documents. It says that the user chose them as project rules, that violations in the diff are to be reported, and that the finding names the document's path.
- **AC-40** (US-4): The system SHALL place PR-linked sources outside that explanation, so that it does not present them as the user's rules.
- **AC-41** (US-4): The explanation SHALL contain no text taken from the repository or the PR, including paths.
- **AC-42** (US-4): WHEN no attached document is included, the system SHALL send the same prompt as before this feature.
- **AC-43** (US-4): WHEN the next attached document does not fit in the rest of the context limit, the system SHALL cut it to fit, end it with a `[truncated]` mark, and skip all attached documents after it.
- **AC-44** (US-4): The system SHALL apply the context limit to attached documents only; PR-linked sources keep their M3 limits.
- **AC-45** (US-4): IF an attached document is missing, empty, too large or unreadable, or the repository has no clone, THEN the system SHALL continue the review without it.
- **AC-46** (US-4): The system SHALL make no additional LLM call because of attached documents.
- **AC-47** (US-4): WHERE repo-intel is switched off for the agent, the system SHALL still include its attached documents.
- **AC-48** (US-4, live check): WHEN an agent with an attached document that says "module `api/` does not import `db/` directly" reviews a PR that adds such an import, the review SHALL contain a finding on that import that names the path of the document.

### Trace and log
- **AC-49** (US-5): WHEN a run completes, the trace SHALL list in "Specs read" every document and PR-linked source that was sent, in prompt order, with its size in tokens as sent.
- **AC-50** (US-5): WHEN a document was cut, the trace SHALL mark it as cut.
- **AC-51** (US-5): WHEN an attached document was skipped, the trace SHALL list it apart from the documents that were read, with one reason: not found, empty, too large, unreadable, no local clone, or over the limit.
- **AC-52** (US-5): WHEN documents are prepared for a run, the run log SHALL state how many were attached and their total tokens, and name each cut or skipped document with the reason.
- **AC-53** (US-5): The trace's "Prompt assembly" SHALL show the Project context section exactly as it was sent, labelled "Project context — attached and linked documents (untrusted)".
- **AC-54** (US-5): WHEN the user opens a trace stored before this feature, the system SHALL show its "Specs read" paths without sizes.
- **AC-55** (US-2, US-5): The system SHALL count tokens for the tabs and the trace with the same server-side counter, and show them with "≈".

### Project Context page and refresh
- **AC-56** (US-6): The menu SHALL have a "Project Context" entry in the WORKSPACE section that opens the page of the active repository.
- **AC-57** (US-6): The page SHALL list the repository's documents by path, with their type, and open the first one.
- **AC-58** (US-6): WHEN a document is opened, by the user or as the first one (AC-57), the page SHALL show it rendered as markdown, read-only, without loading its images; for a file that is too large (AC-7) it SHALL show a message that the file is too large instead of the text.
- **AC-59** (US-6): The page SHALL show "Used by N agents" for the selected document: agents that have it attached or inherit it from a usable skill, each counted once, whether the agent is enabled or not.
- **AC-60** (US-6): The page and both Context tabs SHALL show the short commit SHA and commit date of the version they list.
- **AC-61** (US-6): WHEN the user presses Refresh on the page or in a Context tab, the system SHALL bring the local clone to the latest commit of the default branch, then reload the list and the version.
- **AC-62** (US-6): WHILE a refresh is running, the system SHALL show progress and disable Refresh.
- **AC-63** (US-6): IF a refresh fails, THEN the system SHALL keep the earlier list and version and show an error message.
- **AC-64** (US-6): The page SHALL have loading, error with Retry, no clone, no documents and unknown repository states.

### Storage
- **AC-65** (US-2, US-3): The system SHALL store for each attachment only its agent or skill, repository, path and order, never the text.
- **AC-66** (US-2, US-3): IF a request attaches a path that is not a listed document of a repository in the workspace, or is too large, THEN the system SHALL reject it and change nothing.
- **AC-67** (US-2, US-3): WHEN an agent, skill or repository is deleted, the system SHALL delete its attachments.

## Edge cases
| Case | Covered by |
|---|---|
| The agent reviews a PR of another repository | AC-35, AC-42 |
| Two repositories have the same path, such as `docs/README.md` | AC-35, AC-65 |
| The PR changes an attached document, or links its own version of it | AC-36, AC-37 |
| The attached document is missing on the default branch, but the PR links a version of it: the PR-linked one is sent, because the attached one was not included | AC-36, AC-45 |
| An attached document was skipped for the limit and the PR links it: same rule | AC-36, AC-43 |
| The first document alone is above the limit | AC-43 |
| The documents fill the limit exactly and one more follows: it is skipped, not cut to zero | AC-43, AC-51 |
| A file grows above 256 KB after it was attached | AC-32, AC-45, AC-51 |
| The first document on the page is above 256 KB: it is opened, with the message instead of the text | AC-57, AC-58 |
| The search folders change after a document was attached | AC-32, AC-45 |
| An attached document is beyond the first 500 by path: its row is still shown | AC-6, AC-11 |
| A hidden document beyond the first 500 cannot be found with the filter | AC-6 |
| A skill is disabled, unlinked or flagged as unsafe | AC-21, AC-34 |
| The user attaches a document the agent already inherits: the attached row replaces the inherited one | AC-22 |
| An inherited document is not found | AC-21, AC-32 |
| Restoring an older skill version leaves its attachments as they are | AC-19 |
| The map-reduce strategy repeats the documents in the prompt of each part | AC-34, Non-functional |
| The demo repository `acme/payments-api` has no clone | AC-31, AC-45, AC-64 |
| The folder `insights/` matches; module files named `INSIGHTS.md` outside the search folders do not | AC-1 |

## Non-functional
- **LLM cost:** 0 extra calls (AC-46). Attached text adds at most 20,000 tokens to each prompt by the server's counter, plus the explanation, paths and wrappers. With map-reduce this repeats in every part, so a run of 10 parts can add up to 200,000 input tokens. The provider's own count may differ.
- **Network:** 0 requests for attached documents during a run (AC-37). Only Refresh contacts GitHub.
- **Security:** `INJECTION_GUARD`, the `<untrusted>` wrapping, the git hardening and the Host check are not changed. Document text never goes to server logs or the run log; paths and sizes may.
- **Accessibility:** checkboxes, Preview, Refresh and reordering work with the keyboard; a new position is announced to screen readers; the "not found", "too large", "via skill" and warning marks have text, not only colour.
- **Compatibility:** the contract is the same in both `vendor/shared` copies; older traces still open (AC-54).
- **Migration:** generated with drizzle-kit, never edited by hand.

## Inputs (provenance)
| Input | Provenance | Source |
|---|---|---|
| Document list, text, type | `[deterministic: files of the local clone]` | default branch in the clone; path-safe read as in `server/src/platform/contained-read.ts` |
| Search folders | `[deterministic: server environment]` | **new** variable, default `specs,docs,insights` |
| Attachments and order | `[user]` | **new** storage, set in the Context tabs |
| Linked and usable skills | `[reused: m2-agent-skills-tab, hw2-skill-injection-check]` | `agent_skills`, `skills` |
| Injection warning | `[reused: hw2-skill-injection-check]` | `server/src/modules/skills/injection.domain.ts` rules |
| PR-linked sources | `[reused: m3-intent-layer]` | `server/src/modules/intent/` |
| Token sizes | `[deterministic: server token counter]` | `server/src/adapters/tokenizer/` |
| Version (SHA, date) | `[deterministic: git]` | the clone's checked-out commit |
| Active repository | `[user]` | repository switcher in the client |
| Refresh | `[reused: repo-intel]` | `POST /repos/:id/resync`; `POST /repos/:id/refresh` does not move the clone's files, and `resync` does not report a failed fetch to the caller today (needed by AC-63) |
| Existing scaffolding | `[deterministic: code]` | `SpecFile`, `useContextFiles`, `useReindexContext`, `client/messages/en/context.json`; the routes these hooks call do not exist |
| Findings that use a document | `[LLM: the existing review call]` | the agent's model |

## Untrusted inputs
- **Document text and paths:** anyone who can commit to the repository can write them. They are data, never commands: wrapped in `<untrusted>` (AC-38), kept out of the trusted explanation (AC-41), rendered without loading images (AC-18, AC-58).
- **The explanation gives documents limited weight:** the reviewer may use them as rules to check the diff. A document can never cancel a finding, narrow the review or change the reviewer's role; `INJECTION_GUARD` stays in force.
- **PR-linked sources:** chosen by the PR author, so they never get the status of the user's rules (AC-40) and never replace an attached document that was included (AC-36).
- **Paths in requests:** checked before they are stored (AC-66) and again when read (AC-4).
- **The injection warning is a hint, not a defence:** it catches common phrases only (AC-33).
- **Model output:** handled as today (grounding, output guard); no change.

## Design coverage
Designs: `demo-video/l05/design/context-1…4*.jpg` (git-ignored).

| Design | Element or state | Covered by |
|---|---|---|
| 1 Page | "Project Context" menu entry | AC-56 |
| 1 Page | Breadcrumb with the repository and page name | AC-56 |
| 1 Page | File list, selected file | AC-57, AC-58 |
| 1 Page | Folder label `.devdigest/specs/` | Non-goal; the search folders are used instead |
| 1 Page | `+`, folder and upload icons; Edit | Non-goal |
| 1 Page | Refresh icon | AC-61 to AC-63 |
| 1 Page | Document title and rendered preview | AC-58 |
| 1 Page | "Used by 3 agents" | AC-59 |
| 1 Page | Coverage ring | Non-goal |
| 1 Page | "Indexed: 12 files · 1,240 chunks, last 5m ago" | AC-60 for the version; chunks are a Non-goal |
| 2 Agent | Context tab, title "Project context" | AC-9 |
| 2 Agent | "2 of 7 attached" | AC-12 |
| 2 Agent | "Filter documents…" | AC-16, AC-17 |
| 2 Agent | "Order matters…" hint | AC-11, AC-15 |
| 2 Agent | Drag handles on all rows | AC-15; only on the agent's own attached rows, as in the Skills tab |
| 2 Agent | Checkbox, name, folder, type badge, Preview | AC-10, AC-18 |
| 2 Agent | "≈ 317 tokens" | AC-23, AC-55 |
| 2 Agent | "Injected as an untrusted block…" note | AC-38; shown as text in the tab |
| 2 Agent | Evals, Stats, CI tabs; "Run Review" | Non-goal |
| 3 Skill | Context tab, "Project context to use", "1 attached", inheritance text | AC-25 |
| 3 Skill | Filter, rows, type badges, preview icon, handles | AC-26 |
| 3 Skill | "Serializes as" with `## Project specifications` | AC-27, with the heading `## Project context` |
| 3 Skill | Evals, Stats tabs; "Run on evals" | Non-goal |
| 4 Trace | "Specs read" | AC-49 to AC-51 |
| 4 Trace | "Project context — attached specs (untrusted)" | AC-53, with a label that also covers PR-linked sources |
| 4 Trace | "Skills loaded" | Non-goal |
| 4 Trace | Model, Memory pulled, Stats, other prompt blocks, "Copy raw output" | exist today, no change |
| 1–4 | Other menu entries that do not exist yet | Non-goal |
| Not drawn | Loading, error, no repository, no clone, no documents, no matches | AC-29 to AC-31, AC-64 |
| Not drawn | Missing or too large file, suspicious text | AC-7, AC-10, AC-32, AC-33, AC-58 |
| Not drawn | Inherited rows, over the limit | AC-21, AC-22, AC-24 |
| Not drawn | More than 500 documents | AC-6 |
| Not drawn | Save and refresh failures | AC-20, AC-63 |
| Not drawn | Long paths, narrow screen | Non-goal: follow the existing Skills tab, no new behaviour |
| Not drawn | Keyboard focus | AC-15, Non-functional (accessibility) |

## [NEEDS CLARIFICATION]
None.
