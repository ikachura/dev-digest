# `@devdigest/mcp`

A local stdio [MCP](https://modelcontextprotocol.io) server for DevDigest. From an MCP client
(Claude Code, MCP Inspector) an agent can pick a reviewer, run it on a PR, read the findings and
the repo's conventions, and ask for a PR's blast radius, using `owner/name` and a PR number
instead of ids.

It is a thin HTTP client of the **already running** DevDigest API. `scripts/dev.sh` does not start
it: the MCP client does. Design and rationale: [`specs/m4-mcp-server.md`](../specs/m4-mcp-server.md).

## Setup

1. Start the API (`./scripts/dev.sh` from the repo root).
2. Install the package (Node 22+, npm, no build step):
   ```sh
   cd mcp && npm ci
   ```

### Claude Code

The repo root has a project-scoped [`.mcp.json`](../.mcp.json). Start `claude` from the root,
approve the `devdigest` server, and check it with `/mcp`. Tools appear as
`mcp__devdigest__<tool>`. The chain `list_agents` → `run_agent_on_pr` → `get_findings` was checked
in headless Claude Code (`claude -p`) with this file, and so was `get_blast_radius`.

Do not allowlist `run_agent_on_pr`: it spends money, and the permission prompt is a second check.

`node` must be on the `PATH` of the process that starts the server. Where it is not (for example
with lazy-loaded nvm), point `DEVDIGEST_NODE` at an absolute node path:

```sh
DEVDIGEST_NODE=/absolute/path/to/node claude
```

or register the server in local scope (this entry does not take the `env` or `timeout` from
`.mcp.json`):

```sh
claude mcp add --scope local devdigest -- /absolute/path/to/node /absolute/path/to/dev-digest/mcp/bin/devdigest-mcp.mjs
```

### MCP Inspector

From the repo root:

```sh
npx @modelcontextprotocol/inspector node mcp/bin/devdigest-mcp.mjs

# CLI mode
npx @modelcontextprotocol/inspector --cli node mcp/bin/devdigest-mcp.mjs --method tools/list
npx @modelcontextprotocol/inspector --cli node mcp/bin/devdigest-mcp.mjs --method tools/call \
  --tool-name get_findings --tool-arg repo=acme/payments-api --tool-arg pr=482
```

Raise the Inspector's request timeout before calling `run_agent_on_pr`: a run can take minutes.

## Tools

`repo` is `owner/name` (max 140 characters), `pr` is the PR number. Unknown arguments are
rejected.

| Tool | Input | Returns | Cost |
|---|---|---|---|
| `list_agents` | none | id, name, description, model, `enabled`, `blocks_on`, skill count. Never the system prompt | free |
| `run_agent_on_pr` | `repo`, `pr`, `agent` (name or id) | Waits for the run; verdict and up to 10 findings, `started: "new" \| "joined"` | **paid** |
| `get_findings` | `repo`, `pr`, `run_id?`, `agent?`, `min_severity?` (`CRITICAL` / `WARNING` / `SUGGESTION`, default `SUGGESTION`), `limit?` (1-50, default 10), `detail?` (`concise` default, `full`) | Latest finished review, or the run `run_id`; starts nothing | free |
| `get_conventions` | `repo`, `status?` (`accepted` default, `pending`, `all`), `limit?` (1-100, default 30) | Rules with `file:line` evidence; starts no scan | free |
| `get_blast_radius` | `repo`, `pr`, `limit?` (1-50 symbols, default 10) | Changed symbols, direct callers as `file:line`, endpoints and crons, from the ready index | free |

Result `status` values: `done`, `running` (read it later with `get_findings`), `not_reviewed`
(nothing is known about the PR, which is not the same as no findings), `not_scanned` (no stored
conventions), the blast radius statuses below, and on errors `failed`, `cancelled` or `error`.
Findings are ordered by severity, then confidence; dismissed ones are only counted.

Without `run_id`, if the latest ended run failed or was cancelled and is newer than the shown
review (or there is no review), `get_findings` adds `last_run` (`run_id`, `agent`, `status`,
`reason`) and a `message`.

## `get_blast_radius`

It calls `GET /pulls/:id` (refreshes the changed files), then `GET /pulls/:id/blast`, the same
route as the web card. The map covers direct callers on the default branch at `indexed_sha`, not
the PR head ([limits](../server/src/modules/blast/README.md#limits),
[known gaps](../server/src/modules/blast/README.md#known-gaps)).

| `status` | Meaning |
|---|---|
| `ready` | Map from a complete index |
| `partial` | Map with a `reason`; callers may be missing |
| `no_index` | Impact **unknown**: `totals: null`, a `reason` and a `message` on what to do |
| `no_files` | Impact **unknown**: no changed files stored; `totals: null` and a `message` |

None of them is `isError`.

## `run_agent_on_pr`

```mermaid
sequenceDiagram
  participant C as MCP client
  participant M as mcp server
  participant A as DevDigest API
  C->>M: run_agent_on_pr(repo, pr, agent)
  M->>A: GET /repos, /agents, /repos/:id/pulls
  M->>A: GET /pulls/:id
  Note over M: refuse if disabled agent or no diff text
  M->>A: GET /pulls/:id/runs/active
  alt no active run for this agent
    M->>A: POST /pulls/:id/review {agentId}
  else active run exists
    Note over M: join it
  end
  loop every 4 s until finished or wait limit
    M->>A: GET /pulls/:id/runs
    M-->>C: progress (if requested)
  end
  alt done
    M->>A: GET /pulls/:id/reviews
    M-->>C: verdict and findings
  else wait limit reached
    M-->>C: status running, run_id
  end
```

## Environment

| Variable | Default | Meaning |
|---|---|---|
| `DEVDIGEST_API_URL` | `http://127.0.0.1:3001` | API origin. `http:` on `127.0.0.1`, `localhost` or `[::1]` only; no credentials, path or query |
| `DEVDIGEST_MCP_MAX_RUNS` | `10` | New runs per server process, 0-1000; `0` disables starting runs |
| `DEVDIGEST_MCP_RUN_TIMEOUT_SEC` | `600` | How long `run_agent_on_pr` waits, 1-700 |
| `DEVDIGEST_NODE` | `node` | Used by `.mcp.json` only: the node binary that runs the server |

An invalid value stops the server with a message on stderr.

## Limits

**Cost.** One agent per call. Disabled agents are refused. An active run for the same PR and agent
is joined, not duplicated. The `POST` that starts a run is never retried. No run starts for a PR
without files or without any diff text. Cancelling in the client stops the waiting, not a run that
has already started.

**Size.** A successful result is at most 24,000 characters (findings or rules that do not fit are
counted in `omitted`). Lists: 50 agents. Text caps: agent description 160, `summary` 400, finding
`title` 160, `why` 240 (`concise`) or 2,000 (`full`), `fix` 1,000, convention `rule` 300.
`get_blast_radius`: per symbol 20 callers, 20 endpoints, 20 crons and 5 declaring files; 20 names in
`without_callers`; symbols that do not fit are counted in `omitted_symbols`.

**Time.** API requests time out after 60 s (PR sync), 30 s (PR detail, starting a run) or 15 s
(the rest). `.mcp.json` allows 900 s per tool call.

**Safety.** Findings, PR text and conventions are third-party data. They are returned only as
sanitised JSON string values; this lowers the prompt-injection risk but does not remove it.

## Errors

Errors are results with `isError` and a `message` that names the next step.

| Message is about | What to do |
|---|---|
| API not reachable | Start it with `./scripts/dev.sh` |
| Repository not connected | Add it in the DevDigest web app (the message lists connected repos) |
| Pull request not found | Find the number with `gh pr list --repo <owner/name> --state all`; only recently updated PRs are synced, so also check the GitHub token in Settings |
| Review not started: no diff | Check the GitHub token; a PR with only binary, renamed or very large files cannot be reviewed |
| Unknown, ambiguous or disabled agent | Use a listed name or id, or enable the agent in DevDigest |
| Run not found on this PR | Check `repo` and `pr`, or omit `run_id` |
| Run `failed` / `cancelled` | A failed run without a reason may mean the API restarted |
| Run or review deleted | Call `get_findings` without `run_id` |
| Rate limit | Wait the stated number of seconds |
| HTTP 5xx or unexpected response | Check the API log; API and MCP server may be different versions |
| "The run may have started" | Check `get_findings` before retrying |
| Run limit reached | Restart the server or raise `DEVDIGEST_MCP_MAX_RUNS` |

If the server itself does not start, read its stderr. "dependencies are missing" means `npm ci`
has not been run in `mcp/`.

## Token cost

Measured on a real PR with a large reviewed history. "REST" is every response body the tool had to
read; tokens are estimated as characters / 4.

| Tool | REST chars | Tool chars | REST tokens (est.) | Tool tokens (est.) |
|---|---|---|---|---|
| `list_agents` (6 agents) | 18,164 | 1,201 | 4,541 | 300 |
| `get_findings` (default, 10 findings) | 198,088 | 3,609 | 49,522 | 902 |

`tools/list` is 3,770 characters, about 940 tokens. `get_conventions` is left out: the measured
repo had no accepted conventions, so the number would not be representative.

`get_blast_radius`, on a PR with 92 affected symbols: 4,530 characters (about 1,130 tokens), where
the `/pulls/:id/blast` response body alone is 59,493.

### Context at startup

`/context` of an empty session, Claude Code 2.1.352, 2026-12-24, one MCP server at a time. The
GitHub MCP server was used in read-only mode (`X-MCP-Readonly: true`). Measured while
`get_blast_radius` was still a stub.

| Setup | Tools | Schemas | Total, Tool Search off | Total, Tool Search on |
|---|---|---|---|---|
| Baseline, no MCP server | 0 | 0 | 61.2k | 40.0k |
| `devdigest` | 5 | 1.4k | 62.8k | 40.2k |
| GitHub, toolsets `repos,pull_requests` | 16 | 7.5k | 70.1k | 40.8k |
| GitHub, default toolsets | 27 | 11.8k | 74.5k | 41.0k |
| GitHub, all toolsets | 88 | 34.7k | 98.3k | 42.8k |

- Compare rows within one column. Tool Search also defers Claude Code's own built-in tools, about
  21k tokens, so the two columns differ even without any MCP server.
- With Tool Search on, a server still costs its tool names and instructions: 2.8k for all 88 GitHub
  tools instead of 37k.
- Tool Search does not shrink tool *results*. Compact answers do, see the first table.

To repeat a row:

```sh
ENABLE_TOOL_SEARCH=false claude -p "/context" --strict-mcp-config --mcp-config <file>.json \
  --setting-sources project,local
```

To measure tool results (read-only tools, API running):

```sh
cd mcp && npm run token-audit -- <owner/name> <pr>
```

## Development

```sh
cd mcp
npm run typecheck
npm test          # hermetic: fake API, no DB, GitHub or LLM keys
```

CI: [`.github/workflows/mcp.yml`](../.github/workflows/mcp.yml). Code rules: [`AGENTS.md`](AGENTS.md).
