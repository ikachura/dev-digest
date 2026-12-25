# `project-context` — project documents in reviews

Finds the markdown documents in a repository's local clone, stores which of them are attached
to agents and skills, and prepares the attached ones for a review. It reads the clone only:
no LLM call, and `refresh` is the one method that uses the network.

Requirements: [`specs/SPEC-01-project-context-folder.md`](../../../../specs/SPEC-01-project-context-folder.md).

| File | Role |
|---|---|
| `routes.ts` | the HTTP routes (listed in [`server/README.md`](../../../README.md)) |
| `service.ts` | `ProjectContextService`: `list`, `document`, `refresh`, `attachments`, `setAttachments`, `forReview` |
| `document-store.ts` | walks the clone, reads documents, caches size facts by path + mtime + size |
| `documents.domain.ts` | pure: which files are documents, their type, path order |
| `selection.domain.ts` | pure: prompt order, the token limit, cutting, run-log lines |
| `repository.ts` | `agent_documents` and `skill_documents` (owner, `repo_id`, `path`, `order`; never the text) |
| `constants.ts` | limits and error codes |

## Which files are documents

- A `.md` file below a folder named in `PROJECT_CONTEXT_DIRS` (default `specs`, `docs`,
  `insights`; case-sensitive), at any depth. Its type is the search folder nearest to the file
  (`docs/specs/a.md` → `specs`).
- `node_modules`, `dist`, `build`, `coverage`, `.next`, `out`, `vendor` and `.git` are never
  searched. Symlinks are never listed, and every read is contained in the clone.
- A list holds the first 500 documents by path and counts the rest (`hidden`). The limit is
  about the list only: a path beyond it can still be attached through the API.
- A file above 256 KB is listed as `too_large`, never read, and cannot be newly attached.
- A file with a NUL character (UTF-16, binary) or one that cannot be read is `unreadable`.
- A folder counts as a clone only if `.git/HEAD` holds a ref or a commit and `.git/objects` and
  `.git/refs` are folders (`readCloneHead`); otherwise there is no clone.

## Order and limit

Own documents of the agent come first, in their saved order, then the documents of its usable
skills (linked, enabled, not flagged by the injection check) in skill order. A path that comes up
again keeps its first place only. Attachments are per repository, and a run uses those of the
PR's repository.

Attached text is limited to 20,000 tokens per prompt, `[truncated]` marks included (path lines,
the explanation and the `<untrusted>` wrappers are not counted). The first document that does not
fit is cut and ends with `[truncated]`; every document after it is skipped. It is skipped itself
when there is no room for the mark and at least one token. The Context tabs and the run use the
same function (`planLimit`), so the tab's warning matches the run.

Saving replaces the owner's full ordered list for one repository. Only newly added paths are
checked (422 `document_not_attachable`), so a missing or grown document can stay in the list.
No agent or skill version changes.

## In a review

```mermaid
flowchart LR
  EXEC["reviews/run-executor.ts"] -->|"forReview"| SVC["service.ts"]
  SVC -->|"paths"| DB[("agent_documents<br/>skill_documents")]
  SVC -->|"usableSkills"| AG["AgentsService"]
  SVC -->|"read"| CLONE["local clone"]
  SVC -->|"order + limit"| SEL["selection.domain.ts"]
  SVC -->|"docs · skipped · logLines"| EXEC
  EXEC -->|"attachedDocs, then PR-linked specs"| PROMPT["reviewer-core/prompt.ts<br/>## Project context"]
  EXEC -->|"specs_read · context_documents"| TRACE["run trace"]
```

A document that cannot be sent is skipped with one reason (`not_found`, `empty`, `too_large`,
`unreadable`, `no_clone`, `over_limit`) and the run goes on. The run log gets paths, token counts
and reasons, never document text. The per-agent `repo_intel` switch does not affect attached
documents.
