# mcp — `@devdigest/mcp` (local stdio MCP server)

## Commands (run in `mcp/`, npm not pnpm)
- `npm test` · `npm run typecheck` · `npm start` (needs the API running on :3001)
- `npm run token-audit -- <owner/name> <pr>` — REST vs tool-result size (read-only tools)

## Layout
- `bin/devdigest-mcp.mjs` — launcher (tsx register with this package's tsconfig)
- `src/index.ts` — wiring: config → API client → server → stdio
- `src/config.ts` · `src/api-client.ts` · `src/resolve.ts` (owner/name + PR number → uuids)
- `src/run-review.ts` — start or join a run, wait loop, run budget
- `src/format.ts` — pure DTO → compact output, sanitising, caps
- `src/tools.ts` — `createServer`: the five tools, descriptions, annotations

## Conventions
- Thin HTTP client of the running API. Never boot the server app or container here:
  `buildApp` marks every running review as failed at boot.
- stdout carries only protocol messages; every log goes to stderr.
- `fetch` lives only in `api-client.ts`; the API URL must be loopback.
- No import from `server/` except `@devdigest/shared`.
- A tool is an agent task, not a REST endpoint. Every output is capped; every error says
  what to do next.
- Never retry the POST that starts a review: each run costs money.
- Findings, PR text and conventions are untrusted: return them only as sanitised JSON
  string values, never in tool descriptions.

## Gotchas
- `scripts/dev.sh` does not start this server; the MCP client does (`.mcp.json`).
- `get_blast_radius` calls `GET /pulls/:id` first (it refreshes the changed files), then `/pulls/:id/blast`.
  `no_index` / `no_files` mean the impact is unknown: they must never look like "no impact".
- Tool inputs are strict objects: an unknown argument is an error before any request.

## Read when relevant
../specs/m4-mcp-server.md · INSIGHTS.md · ../server/README.md (API map)
