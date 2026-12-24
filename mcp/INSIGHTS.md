# mcp — Insights

Append-only: add entries, never rewrite; correct with a new dated entry.
Entry format: `- YYYY-MM-DD — <insight> (<file:line>)`. Written via /engineering-insights.

## What Works

## What Doesn't Work
- 2026-12-24 — Checking only that a PR has files before a paid run: GitHub omits `patch` for binary, renamed and very large files, and the API's fallback diff skips files without one, so the model reviews nothing and answers "approve, 100" (demo PR #482 has such a review). Require at least one file with a patch (src/run-review.ts, `begin`)
- 2026-12-24 — Waiting for a 404 to detect a stale PR id: `GET /pulls/:id/runs` answers `[]` for a PR that no longer exists, only `/reviews` returns 404. A run missing on a cached id must be looked up again on a fresh id (src/resolve.ts, `withPr`)

## Codebase Patterns
- 2026-12-24 — Treat a review as finished only when its run is `done`: the API stores the review row first, then its findings, then marks the run, so in between a bad PR looks clean. For the same reason read `/runs` before `/reviews` (src/tools.ts, `latestFinished`)

## Tool & Library Notes
- 2026-12-24 — The tsconfig `zod` alias must be `./node_modules/zod/index`, not the bare folder: the folder resolves to the `.d.cts` typings while the MCP SDK uses `.d.ts`, and comparing the two in `registerTool` runs `tsc` out of memory (tsconfig.json)
- 2026-12-24 — To run this package outside the full checkout, copy `server/package.json` next to `server/src/vendor/shared`: without its `"type": "module"` tsx loads the contracts as CommonJS and fails with "does not provide an export named 'Agent'" (bin/devdigest-mcp.mjs)
- 2026-12-24 — When installing through a private registry mirror, use `npm install --omit-lockfile-registry-resolved`: otherwise its URLs land in the committed lockfile and CI cannot download from them (package-lock.json)
- 2026-12-24 — A raw-shape `inputSchema` drops unknown arguments silently although tools/list says `additionalProperties: false`, so a misspelled `runId` reads the wrong run. Register `z.object({...}).strict()` (src/tools.ts)

## Recurring Errors & Fixes

## Session Notes
- 2026-12-24 — M4 MCP server: five tools over stdio, thin HTTP client, cost guards in code, blast radius as an honest stub (specs/m4-mcp-server.md)
- 2026-12-24 — HW04: `get_blast_radius` reads `GET /pulls/:id/blast`; `get_findings` surfaces a newer failed or cancelled run (specs/hw04-blast-radius.md)

## Open Questions
