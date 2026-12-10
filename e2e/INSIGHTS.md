# e2e — Insights

Append-only: add entries, never rewrite; correct with a new dated entry.
Entry format: `- YYYY-MM-DD — <insight> (<file:line>)`. Written via /engineering-insights.

## What Works

## What Doesn't Work

## Codebase Patterns

## Tool & Library Notes

## Recurring Errors & Fixes
- 2026-12-11 — `agent-browser wait --text` matches rendered text (`innerText`), so a label styled `textTransform: "uppercase"` (e.g. `cs.outdatedTitle` in `client/src/components/diff-viewer/comments.ts:169`) never matches its mixed-case i18n string. Wait on non-transformed text (a hint or body line) instead (`specs/05-pr-diff.flow.json:17`).

## Session Notes
- 2026-12-11 — HW03: flow 05 failed in CI on the uppercased "Findings outside the visible diff" title; switched to the hint text.

## Open Questions
