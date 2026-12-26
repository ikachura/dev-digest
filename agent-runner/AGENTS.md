# agent-runner — `@devdigest/agent-runner` (DevDigest reviewer for GitHub Actions)

## Commands (run in `agent-runner/`, npm not pnpm)
- `npm test` · `npm run typecheck`
- `npm run build` — ncc bundle in `dist/` (git-ignored); needs `reviewer-core/node_modules`

## Layout
- `src/index.ts` — CLI entry: reads the environment, wires real fs/fetch/OpenRouter, sets the exit code
- `src/run.ts` — `runCi`, the whole flow with injected dependencies; tests start here
- `src/manifest.ts` · `src/skills.ts` — read and validate `.devdigest/` of the target repo
- `src/context.ts` · `src/github.ts` — PR data from the Actions environment, GitHub REST calls
- `src/diff.ts` — unified-diff parser, removal of DevDigest's own exported files
- `src/artifact.ts` — `devdigest-result.json`

## Conventions
- Runs in another repo's CI: no server, no DB, no `SecretsProvider`. `OPENROUTER_API_KEY` and
  `GITHUB_TOKEN` come from `process.env`, read only in `index.ts` / `run.ts`. Never log them or put
  them in the artifact or a comment.
- `reviewer-core` and `@devdigest/shared` are used as TypeScript source through path aliases.
- Never re-implement the engine: grounding, `wrapUntrusted` and the injection guard come from
  `reviewPullRequest`.
- Verdict and exit code come from grounded findings and `ci_fail_on`, never from the model's verdict.
- Any failure before a grounded review: exit 1, nothing posted, no artifact.
- Diff, PR title and body, manifest and skills of the target repo are untrusted.

## Gotchas
- The bundle is copied into target repos: a change here reaches them only with a new export.
- ncc also writes `dist/382.index.js` (file uploads of the OpenAI SDK, never used here): `index.js` alone is enough.
- The bundle is ESM: under a target `package.json` with `"type": "commonjs"` a `.js` name fails to load.
- `GITHUB_TOKEN` of Actions may not approve a PR: `APPROVE` is posted as `COMMENT`.
- One inline comment on a line GitHub does not know fails the whole review with 422; the runner then
  posts the body alone.

## Read when relevant
README.md · INSIGHTS.md · ../reviewer-core/README.md
