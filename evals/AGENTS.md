# evals — `@devdigest/evals` (regression evals of our own harness)

Checks skills, subagents and project instructions of THIS repository. Not the product's reviewer agents.

## Commands (run in `evals/`, pnpm)
- `pnpm test` · `pnpm typecheck` · `pnpm eval:quality` — free, no model
- `pnpm eval:skills` · `eval:agents` · `eval:workflow` — one run, through the Claude Code subscription
- `pnpm eval:repeat skills/<name> -n 5 --label v1`, then `pnpm eval:delta v1 v2 [--md file]`
- `pnpm eval:benchmark skills/<name> -n 5` — with and without the skill
- `pnpm eval:scaffold <skill>` / `--agent <agent>` — empty case files
- `pnpm eval:budget --since <usd> --limit <usd> --reserve <usd>` — before every paid batch

## Layout
- `skills/<name>/`, `agents/<name>/`, `workflow/` — `*.cases.ts` (data), `*.eval.ts`, `fixtures/`
- `src/dsl/case.ts` — the one path run → score → record → assert
- `src/scoring/` — `checks.ts`, `test-file.ts` (code checks), `llm-judge.ts`
- `src/runtime/` — Claude Agent SDK and OpenRouter runs, sandbox, environment
- `src/records/` — records, versions, series, benchmark · `src/ci/` — what GitHub Actions runs
- `reports/` — measured comparisons, committed · `results/` — raw records and answers, git-ignored

## Conventions
- Code before judge: a judge practice is only for meaning that a text, a pattern or a function cannot decide.
- All code checks must pass. The threshold is only for judge practices.
- `blocking: true` only after calibration on the CI models: at least 4 of 5 runs pass, and at most 1 of 5 with the
  protected rule removed. The numbers go to `reports/ci-calibration.md`. How: README.md, "Calibrate a case".
- A failed check is read before anything is changed: is it the artifact, the case or the check that is wrong?
- No comment in a fixture hints at the expected answer. The source of a case stands above it, not in the prompt.
- One run proves nothing. Conclusions come from a series of 5.

## Gotchas
- During a series do not edit its artifact, its cases or `src/`. A series whose artifact or case changed is not saved.
- Any edit of a cases file, even a comment, changes the version of all its cases. Only a `blocking:` line does not.
- `.claude/skills` and `.claude/agents` are links: a diff shows only `.agents/...`.
- The model under test cannot read `evals/`, `specs/SPEC-10*`, `my-learning/`, `*.local.md`, `.env` files or anything outside the repository.
- Under `EVAL_BACKEND=openrouter` the child process inherits nothing of the Claude session it was started from. Keep it
  so: otherwise the login of the session goes to OpenRouter instead of the key (`src/runtime/env.ts`).
- `proxy/` (LiteLLM) comes with the course and is not used here.

## Read when relevant
README.md · INSIGHTS.md · reports/ · ../specs/SPEC-10-harness-evals.md
