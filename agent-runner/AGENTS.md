# agent-runner — `@devdigest/agent-runner` (DevDigest reviewer for GitHub Actions)

## Commands (run in `agent-runner/`, npm not pnpm)
- `npm test` · `npm run typecheck`
- `npm run build` — ncc bundle in `dist/` (git-ignored); needs `reviewer-core/node_modules`

## Layout
- `src/index.ts` — CLI entry: wires real fs/fetch/OpenRouter, the only file that prints, sets `outcome` and the exit code
- `src/run.ts` — `runCi`, the whole flow with injected dependencies; tests start here
- `src/manifest.ts` · `src/skills.ts` — read and validate `.devdigest/` of the target repo
- `src/context.ts` · `src/github.ts` — PR data from the Actions environment, GitHub REST calls
- `src/diff.ts` — unified-diff parser, removal of DevDigest's own exported files
- `src/artifact.ts` — `devdigest-result.json`
- `src/workflow-check.ts` — `check-workflow`: the studio's check of a workflow edited by hand
- `test/` — the built bundle, and the studio's exported files read back by the runner

## Conventions
- Runs in another repo's CI: no server, no DB, no `SecretsProvider`. `OPENROUTER_API_KEY` and
  `GITHUB_TOKEN` come from `process.env`, read only in `index.ts` / `run.ts`. Never log them or put
  them in the artifact or a comment.
- `reviewer-core` and `@devdigest/shared` are used as TypeScript source through path aliases.
- Never re-implement the engine: grounding, `wrapUntrusted` and the injection guard come from
  `reviewPullRequest`.
- Verdict and exit code come from grounded findings and `ci_fail_on`, never from the model's verdict.
- Outcomes: `reviewed` and `nothing_to_review` exit 0; `blocked` and `failed` exit 1. The last step of
  the workflow accepts only the first two. A problem never ends as a pass.
- The order of the checks in `run.ts` is part of the spec (SPEC-09 AC-24). Every pass first asks GitHub that
  the PR still has the event's head commit and base branch: a job started again keeps its old event.
- Any failure before a grounded review: `failed`, nothing posted, no artifact. A refused post is
  `failed` too, but the artifact exists.
- Print only own texts plus `errorKind()`, never a message of GitHub, OpenRouter or a parser.
  Exception: `check-workflow` gives the parser's reason back to the author of the text.
- Only `@devdigest/ci/*` in `test/` reaches into `server/src/modules/ci`; `src/` never does.
- Diff, PR title and body, manifest and skills of the target repo are untrusted.

## Gotchas
- `dist/index.js` is exported as `.devdigest/runner/index.mjs`. Build before the tests: the bundle tests are
  skipped without `dist/` (and fail without it when `CI` is set).
- The bundle is copied into target repos: a change here reaches them only with a new export.
- ncc also writes `dist/382.index.js` (file uploads of the OpenAI SDK, never used here): `index.js` alone is enough.
- Keep the `.mjs` name: the bundle is ESM, and under a target `package.json` with `"type": "commonjs"` a `.js` name fails to load.
- `GITHUB_TOKEN` of Actions may not approve a PR: `APPROVE` is posted as `COMMENT`.
- So a passing run dismisses the runner's own `CHANGES_REQUESTED` reviews, or they would block forever.
  It knows them by the marker `<!-- devdigest-review agent=… -->`: do not change its text.
- One inline comment on a line GitHub does not know fails the whole review with 422; the runner then
  posts the body alone.

## Read when relevant
README.md · INSIGHTS.md · ../reviewer-core/README.md
