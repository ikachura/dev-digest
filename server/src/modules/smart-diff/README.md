# `smart-diff` — files grouped by role (M3)

`GET /pulls/:id/smart-diff` returns the PR's changed files grouped by role
(`core → tests → wiring → docs → boilerplate`, empty groups omitted) and, per file,
the start lines of the active review findings (`finding_lines`). The client uses it
for the "Smart order" of the Diff tab. It is pure DB reads: **no LLM, no GitHub**.
Spec: [`specs/hw03-smart-diff.md`](../../../../specs/hw03-smart-diff.md).

| File | Role |
|---|---|
| `routes.ts` | thin route; `SmartDiff.parse` on the output |
| `service.ts` | `SmartDiffService.get`: PR in workspace → files → review refs → latest ids → findings → `buildSmartDiff` |
| `repository.ts` | read-only Drizzle queries (`pullInWorkspace`, `listFiles`, `listReviewRefs`, `listFindings`) |
| `smart-diff.domain.ts` | pure: `latestReviewIds`, `findingLinesByFile`, `buildSmartDiff` |
| `classify.domain.ts` | pure: glob matcher and `classifyFile` |
| `constants.ts` | `ROLE_ORDER`, `ROLE_RULES`, `DEFAULT_ROLE` |

## Data flow

```mermaid
flowchart LR
  subgraph Server
    R["routes.ts<br/>GET /pulls/:id/smart-diff"] --> S["service.ts<br/>SmartDiffService.get"]
    S --> Q["repository.ts"]
    Q -->|"pr_files"| S
    Q -->|"reviews kind=review, findings"| S
    S --> L["latestReviewIds"]
    L -->|"review ids"| F["repository.listFindings"]
    F --> B["buildSmartDiff"]
    B --> C["classifyFile<br/>(ROLE_RULES)"]
  end
  B -->|"SmartDiff: groups + finding_lines"| H["client useSmartDiff"]
  H --> J["DiffTab<br/>joinGroupFiles"]
  P["client usePrReviews"] -->|"finding records"| J
  PF["pr.files"] -->|"patches"| J
```

The server only decides **group structure and finding start lines**. The client joins that
with `pr.files` (patches) and the PR's reviews (finding text, accept/dismiss). The
server answers 404 for a PR outside the workspace and 422 for a non-uuid id.

## Roles and precedence

Display order is `ROLE_ORDER`. Classification precedence is `ROLE_RULES`: boilerplate,
then tests, then wiring, then docs; the first match wins and no match means `core`.

## Glob semantics (D7)

The path is normalised (`\` to `/`, leading `./` or `/` removed). A pattern without `/`
matches the basename at any depth; a pattern with `/` matches the whole path from the
repo root. `**/` = zero or more directories, trailing `/**` = everything below, `*` =
any run except `/`. Case-sensitive, no dependency.

## Latest-review rule

Only the newest `kind='review'` review of each agent counts (agent-less reviews each
count on their own); dismissed findings are dropped. The rule lives in
`latestReviewIds` and is mirrored in `pulls/routes.ts` (PR-list `findings_summary`)
and `client/src/components/findings/summary.ts` (`latestReviewPerAgent`) — keep the
three in sync.

## Demo data (PR #482)

`db/seed-demo-pr.ts` (pure data, no imports) holds 9 demo files with real patches and 4
findings; `db/seed.ts` refreshes them outside the `if (!pr)` branch, so an older dev DB is
upgraded in place: files are rewritten only when the stored (path, patch) set differs,
findings are added per missing title on the seed review (a deleted seed review is not
recreated). It is idempotent and touches only the demo PR. **An existing dev DB needs
`pnpm db:seed` once** (from `server/`) to show the new files and findings.

## Reuse

`split_suggestion` is a stub (`too_big: false`); L08 reuses `ROLE_RULES` as a prompt filter.
