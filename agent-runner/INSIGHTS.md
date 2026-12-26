# agent-runner — Insights

Append-only: add entries, never rewrite; correct with a new dated entry.
Entry format: `- YYYY-MM-DD — <insight> (<file:line>)`. Written via /engineering-insights.
Entries dated 2026-07-08 come from the course author, with the package.

## What Works

## What Doesn't Work
- 2026-07-08 — `typecheck` fails with `Cannot find module 'zod'` / `'openai'` in `reviewer-core/src/llm/` when `reviewer-core/node_modules` is missing: TypeScript looks upwards from the importing file and never into `agent-runner/node_modules` (tsconfig.json)

## Codebase Patterns

## Tool & Library Notes
- 2026-07-08 — `@vercel/ncc` goes from 0.38.4 straight to 0.43.0, so `^0.38.3` never picks the newer line (package.json)

## Recurring Errors & Fixes
- 2026-07-08 — `split('\n')` of a diff that ends with a newline gives one extra empty element; counted as a context line it lets the grounding gate accept a finding one line past the hunk (src/diff.ts, `parseUnifiedDiff`)
- 2026-12-26 — Inside a hunk a removed `-- comment` reads as `--- comment` and an added `++x` as `+++x`. A parser that treats them as file headers loses the line and renames the file; headers count only before the first hunk (src/diff.ts, `parseUnifiedDiff`)
