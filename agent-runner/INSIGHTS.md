# agent-runner — Insights

Append-only: add entries, never rewrite; correct with a new dated entry.
Entry format: `- YYYY-MM-DD — <insight> (<file:line>)`. Written via /engineering-insights.
Entries dated 2026-07-08 come from the course author, with the package.

## What Works

## What Doesn't Work
- 2026-07-08 — `typecheck` fails with `Cannot find module 'zod'` / `'openai'` in `reviewer-core/src/llm/` when `reviewer-core/node_modules` is missing: TypeScript looks upwards from the importing file and never into `agent-runner/node_modules` (tsconfig.json)

## Codebase Patterns

## Tool & Library Notes
- 2026-12-26 — `server/src/vendor/shared` imports `zod`, and in CI there is no `server/node_modules`: without the `zod` path alias typecheck and the ncc build fail although vitest passes (tsconfig.json)
- 2026-07-08 — `@vercel/ncc` goes from 0.38.4 straight to 0.43.0, so `^0.38.3` never picks the newer line (package.json)

## Recurring Errors & Fixes
- 2026-07-08 — `split('\n')` of a diff that ends with a newline gives one extra empty element; counted as a context line it lets the grounding gate accept a finding one line past the hunk (src/diff.ts, `parseUnifiedDiff`)
- 2026-12-26 — Inside a hunk a removed `-- comment` reads as `--- comment` and an added `++x` as `+++x`. A parser that treats them as file headers loses the line and renames the file; headers count only before the first hunk (src/diff.ts, `parseUnifiedDiff`)
- 2026-12-26 — Git prints a non-ASCII or special path quoted with octal bytes (`"b/src/\303\251.ts"`). Taken literally, the path matches no finding, grounding drops them all and the gate passes; unquote before use (src/diff.ts, `headerPath`)
- 2026-12-26 — Comparing `import.meta.url` with `file://${argv[1]}` fails for a path with a space or a symlink: the CLI then does nothing and exits 0, which CI shows as a passed review. Compare real paths (src/index.ts, `isDirectRun`)
- 2026-12-26 — `^` with the `m` flag also matches after U+2028, U+2029 and CR. An added line `x<U+2028>diff --git a/.devdigest/a …` cut the diff there, and the rest of the file was dropped as an own file: hidden from the review, which passed. Split a diff on `\n` only (src/diff.ts, `stripIgnoredFiles`)
- 2026-12-26 — Map-reduce sends one part per parsed file and finds it by the plain path in the `diff --git` line. A quoted name was sent without its changes; deleted, binary, rename-only and mode-only files were not sent at all, and the review passed. Any section without a parsed file → one pass over the raw text (src/diff.ts, `canSliceByFile`)
- 2026-12-26 — `[].every(...)` is true: an empty list of changed files would count as "only own files" and pass. Ask for at least one file and a complete list (src/run.ts, step 3)
