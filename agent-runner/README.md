# @devdigest/agent-runner

The **DevDigest CI runner** — a standalone CLI that runs a DevDigest review agent
inside a *target repository's own CI* (GitHub Actions), entirely outside this
repo's server, its DI graph, and its Postgres instance.

`src/index.ts` is bundled by `ncc` into one self-contained file, `dist/index.js`. The
studio exports it as `.devdigest/runner/index.mjs` (Node loads an `.mjs` file as ESM
whatever the root `package.json` says), and the generated workflow starts it with
`node .devdigest/runner/index.mjs`. Spec: [SPEC-09](../specs/SPEC-09-export-to-ci.md).

## What it does

The order is part of the spec (AC-24): the first condition that applies decides.

1. **API key.** Missing → failed. Nothing else is read.
2. **Agent.** Reads `.devdigest/agents/$DEVDIGEST_AGENT.yaml`, validates it against
   `AgentManifest`, and reads its skills. Other manifests are ignored.
3. **Changed files** between the two commits of the event. Only DevDigest's own files
   (`.devdigest/**`, `.github/workflows/devdigest-review.yml`) → nothing to review, if the
   PR still has the head commit and base branch of the event; otherwise outdated, failed.
   A list of 300 files may be cut, so it never counts as "only own files".
4. **Diff.** HTTP 406 → too large, failed. Then the same check of head commit and base
   branch → outdated, failed.
5. **Review** by `reviewPullRequest`, the engine of the studio, over the diff without the
   own files. If a change has no parsed file (deleted, binary, renamed only) or a quoted
   name, map-reduce would lose it, so the whole diff goes in one pass. Verdict and gate
   come from the grounded findings and `ci_fail_on`.
6. **Result file** `devdigest-result.json` (`CiResultArtifact`: numbers and versions only).
7. **Post** on the reviewed commit: a review, a comment that names the commit, or nothing.
8. **Earlier requests.** After a passing `github_review`, the runner dismisses its own earlier
   "Changes requested" reviews (known by a hidden marker), unless the PR has a newer commit or another base.
   A failure here is a warning and changes nothing else.
9. **Outcome and exit code.**

`src/run.ts` (`runCi`) holds this flow with injected dependencies; `src/index.ts` wires
them to the real world and is the only file that prints.

## Requirements — sibling source packages

This package is **not fully self-contained on its own**. It consumes
`reviewer-core` and the shared Zod contracts **as raw TypeScript source** via
`tsconfig.json` path aliases (exactly like the server does — this is intended,
not a workaround; `reviewer-core` emits no JS). To typecheck, test, or build the
runner, these folders **must exist as siblings** in the expected layout:

```
<repo-root>/
├── agent-runner/                      # this package
│   └── tsconfig.json                  # declares the aliases below
├── reviewer-core/
│   └── src/index.ts                   # → @devdigest/reviewer-core
└── server/
    └── src/vendor/shared/
        └── index.ts                   # → @devdigest/shared
```

Path aliases declared in `agent-runner/tsconfig.json`:

| Alias | Resolves to |
|-------|-------------|
| `@devdigest/reviewer-core` | `../reviewer-core/src/index.ts` |
| `@devdigest/reviewer-core/*` | `../reviewer-core/src/*` |
| `@devdigest/shared` | `../server/src/vendor/shared/index.ts` |
| `@devdigest/shared/*` | `../server/src/vendor/shared/*` |
| `@devdigest/ci/*` | `../server/src/modules/ci/*` (tests only) |

If you lift this module onto a fresh branch or repo, bring `reviewer-core/` and
`server/src/vendor/shared/` along (or re-point the aliases). `npm run build` (`ncc`)
inlines both packages plus their transitive deps into `dist/index.js`, so the
**shipped bundle** has zero runtime imports from `node_modules/@devdigest/*` — the
sibling requirement is a **build/dev-time** requirement only.

## Commands

```bash
npm install         # install deps (yaml, zod + dev tooling)
npm run typecheck   # tsc --noEmit -p tsconfig.json
npm run build       # ncc build src/index.ts -o dist  →  dist/index.js
npm test            # vitest run (no network); the bundle tests need a build and are skipped without one
```

`dist/` and `node_modules/` are git-ignored — `dist/index.js` is a generated
artifact, regenerate it with `npm run build`.

## Runtime environment (set by the target repo's workflow)

The runner reads these directly from `process.env`. This is the **correct and
only** channel for secrets here: the bundle runs in someone else's CI, where
there is no `SecretsProvider` / DI graph to inject from (see `AGENTS.md`).

| Variable | Required | Purpose |
|----------|----------|---------|
| `OPENROUTER_API_KEY` | yes | LLM credential → `OpenRouterProvider` |
| `DEVDIGEST_AGENT` | yes | manifest to use: its file name without `.yaml` |
| `GITHUB_TOKEN` | when posting | GitHub requests and the post |
| `DEVDIGEST_POST_AS` | no | `github_review` (default) \| `pr_comment` \| `none`; anything else fails |
| `GITHUB_REPOSITORY`, `GITHUB_REPOSITORY_ID`, `GITHUB_RUN_ID`, `GITHUB_RUN_ATTEMPT` | set by Actions | what the result belongs to |
| `GITHUB_EVENT_PATH` | set by Actions | `pull_request` event: number, base and head commit, title, body |
| `GITHUB_API_URL` | set by Actions | API address (default `https://api.github.com`) |
| `GITHUB_OUTPUT` | set by Actions | file for the output `outcome` |
| `DEVDIGEST_DIR` | no | override the `.devdigest` dir (default: `cwd/.devdigest`) |
| `DEVDIGEST_RESULT_PATH` | no | override the result path (default: `cwd/devdigest-result.json`) |

The log has only texts of the runner itself: what failed and an HTTP status or kind of
error, never an answer of GitHub, OpenRouter or a parser. As a last step the values of the
API key and the token are cut out of every printed line.

## Outcomes and exit codes

| Output `outcome` | Exit | Meaning |
|---|---|---|
| `reviewed` | 0 | review finished, no finding at or above `ci_fail_on` |
| `nothing_to_review` | 0 | only DevDigest's own files are changed |
| `blocked` | 1 | at least one finding at or above `ci_fail_on` |
| `failed` | 1 | any problem. Nothing is posted and there is no result, except when GitHub refused the post: then the result file exists |

The last step of the workflow fails unless the outcome is one of the first two, so a runner
that ends without a word is a failed check.

## `check-workflow`

`node dist/index.js check-workflow` reads the text of a workflow from stdin; the studio uses
it for a workflow edited by hand. It needs no environment.

| Exit | Meaning |
|---|---|
| 0 | accepted |
| 2 | refused: not valid YAML, not one mapping, or it runs on `pull_request_target`; the reason is on stdout |
| else | could not check |

## Invariants (do not break)

Because this package embeds `reviewer-core`'s pipeline into an artifact that
leaves this repo, it must preserve every reviewer-core invariant:

- The `groundFindings()` gate is mandatory — never skip or make it conditional.
  An all-dropped result is a valid zero-finding APPROVE, not an error.
- `wrapUntrusted()` + `INJECTION_GUARD` must wrap the diff and PR body before they
  reach the prompt — reuse `assemblePrompt`; never hand-roll it.
- The posted verdict and exit code come from the **deterministic** gate against
  the manifest's `ci_fail_on`, never the model's self-reported verdict.

See `AGENTS.md` for the rules and `INSIGHTS.md` for gotchas.
