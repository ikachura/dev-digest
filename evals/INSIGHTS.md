# evals — Insights

Append-only: add entries, never rewrite; correct with a new dated entry.
Entry format: `- YYYY-MM-DD — <insight> (<file:line>)`. Written via /engineering-insights.

## What Works
- 2026-12-27 — To make a weak model follow a rule, write the exact form it has to produce ("the expected value is always `expect.any(String)`"). On deepseek-chat rule 7 of `unit-testing` went from 0-2 of 5 to 5 of 5 with that sentence alone (../.agents/skills/unit-testing/SKILL.md)
- 2026-12-27 — Let a fresh agent review checks and engine BEFORE the first series: any later fix of a check makes a finished series worthless. Two rounds found 20 defects here, among them a wrong answer that counted as a pass (src/scoring/test-file.ts)

## What Doesn't Work
- 2026-12-27 — A "wrong" example or a warning in a skill: weak models copy it. Naming `restoreAllMocks` as the wrong call moved the network case from 3 of 5 to 0 of 5, and the text of the wrong example came back in the answers (../.agents/skills/unit-testing/SKILL.md)
- 2026-12-27 — A fixture that invites breaking the rule under test: `summarizeDiff` trimmed the text of the model, so a good tester had a reason to compare it exactly. Four versions of the skill did not help, a simpler fixture and a direct sentence did (skills/unit-testing/fixtures/summarize-diff.ts)
- 2026-12-27 — Starting the Agent SDK with another `ANTHROPIC_BASE_URL` from inside a Claude Code session: the inherited `CLAUDE_*` variables win over `ANTHROPIC_AUTH_TOKEN`, and the login of the session is sent to the other provider. Remove all of them and give the child an empty `CLAUDE_CONFIG_DIR`; check on a local stub which header is sent (src/runtime/env.ts, `sdkEnv`)

## Codebase Patterns

## Tool & Library Notes
- 2026-12-27 — In settings passed to the SDK as an object, `Read(/evals/**)` denies nothing: a single slash is relative to the settings file, and there is none. Use `Read(//absolute/path/**)`, and `blockReadsOutsideWorkingDirectories` for the rest of the disk (src/runtime/run-claude.ts, `DENIED_READS`)
- 2026-12-27 — `vitest list --json agents` takes `agents` as the name of the output file. Put `--json` last (src/run-vitest.ts, `listCases`)
- 2026-12-27 — `vi.restoreAllMocks()` in vitest 2.1 does not bring back a global replaced with `vi.stubGlobal()`; only `vi.unstubAllGlobals()` does (src/scoring/test-file.ts, `fetchIsRestored`)
- 2026-12-27 — bash 3.2 of macOS: `${text//a/b}` and `${text#*a}` take 3 s on 22 KB and minutes on 100 KB. A hook that does this on every command times out, and a timed-out PreToolUse hook lets the command run unless it has `"onFailure": "block"` (../.agents/hooks/pre-push-gate.sh)

## Recurring Errors & Fixes

## Session Notes
- 2026-12-27 — SPEC-10: engine of the course adapted (three-state results, code checks, versions, closed sandbox), evals of `unit-testing`, `onion-architecture`, `test-writer-backend`, `architecture-reviewer` and the workflow, `evals.yml`, gate before push (../specs/SPEC-10-harness-evals.md)

## Open Questions
- 2026-12-27 — Haiku 4.5 does not use the skill `engineering-insights` on a real discovery (workflow case, 0 of 1 locally). Its description may need work; not changed in SPEC-10.
