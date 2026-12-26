---
name: run-plan
description: Executes an implementation plan the user has approved — checks the spec and plan first, runs the work units in the plan's mode (parallel subagents in waves, or the main session unit by unit), then reviews, tests, live check, plan-verifier and docs, with one commit per stage when the user allowed commits. Use when the user asks to run, execute or continue a plan (`*.plan.md`) or after they approved one.
argument-hint: "<path to the .plan.md> [unit to resume from]"
---

# Run a plan

Input: `$ARGUMENTS`, the path of a `*.plan.md` (`specs/README.md` says where they live). The main session
runs this skill; it hands work out and never lets a subagent start another run.
The rules for agents, reviews and fixes are in root `AGENTS.md` ("Subagents", "After the code"). This
skill gives the order and the gates; it does not repeat them.

## 1. Gate — stop if any answer is no
- The user approved this plan in their own words. A finished plan is not an approved one.
- The spec next to it says `Status: approved` and has no `[NEEDS CLARIFICATION]` that affects the plan.
  A plan with `Spec: none` quotes the user's consent instead.
- The plan's "Cross-model review" has no open finding, or the user agreed to go without that review.
- Every `AC-n` of the spec is in the plan's Coverage, and every unit names what it covers.
- The spec has not changed since the plan was made (`git log` of both files). If it has, send the
  difference to `implementation-planner` first.
- `git status`: note changes that are not part of this plan. They stay out of every commit.

If the run stopped earlier, find the finished units by their commits and files, check their `done when`,
and go on with the next one.

## 2. Units
**`multi-agent`** — for each wave, in one message, start one agent per unit with: the unit block word for
word, the paths of the plan and the spec, and the unit's `model` as the override. Do not paste files or
retell the spec. Start the next wave only when every unit reports `DONE`.
- `BLOCKED` / `PARTIAL`: settle the cause (a file to own, a missing interface) and resume the same agent.
- After each wave run typecheck and the affected tests of the touched packages yourself: agents that
  work side by side see each other's half-finished files.
- After a wave with UI, open each changed screen in the browser at once, next to the design if there is one, and
  look at layout, styles, loading, empty and error states: in a narrow (about 1000 px) and a wide window, and
  scrolled to the end of a long list (only the panel may scroll, never the whole page). Tests do not see these. Send defects to the unit's
  agent before the next wave. This is a quick look, not the live check of step 3.

**`single-thread`** — do the units in order; pass each unit's `verify`, and the same quick look if it has UI,
before the next one.

A unit that cannot be done as planned is not improvised: a change of *how* goes back to
`implementation-planner`, a change of *what* to `spec-creator` and the user.

## 3. After the code
Follow "After the code" in root `AGENTS.md`, in its order, with its fix loop. Before `plan-verifier`, collect
for it: the commands run with their results, the live check notes, the reviewer report and the "Red → green
evidence" of the test writers and implementers (proof that each new test can fail). Name the items that
are `CI only`, and the docs units: they are due only after its `PASS`, so it lists them as `NOT DUE (docs)`,
and you check their `done when` yourself once the docs are written.

## 4. Commits
Only if the user allowed commits for this run; otherwise ask at each stage. Never push.
Subagents never commit. Before an experiment that changes a source file, commit it or keep a copy. One commit per stage, each with only that stage's files:

| Stage | Message |
|---|---|
| spec approved | `docs(spec): SPEC-NN <feature>` |
| plan approved | `docs(plan): SPEC-NN <feature>` |
| units done and checked | `feat(<scope>): <what> (SPEC-NN AC-…)`, one per wave or coherent slice |
| review fixes | `fix(<scope>): …` |
| tests | `test(<scope>): … (SPEC-NN AC-…)` |
| verifier `PASS`, spec set to `implemented`, docs | `docs: …` |

## 5. Finish
Show the user: the verifier's matrix `AC → unit → test → commit` with the open rows first, what was checked
live, what was not verified, and the cost only if a retro measured it. Then remind them that `/workflow-retro`
and `/pr-self-review` are theirs to start.
