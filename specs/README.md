# Feature specs

One spec per feature, written by the `spec-creator` agent and approved by the user before
planning. A spec says what and why; the plan says how, and never changes the requirements.

## Where a spec goes

| The feature changes | Folder |
|---|---|
| one package (`server`, `client`, `reviewer-core`, `mcp`) | `<package>/specs/` |
| several packages, a shared contract, or only `e2e` | `specs/` (here) |

`e2e/specs/` holds test flows, not feature specs.

## Files

- `SPEC-NN-<slug>.md` — the spec. `NN` is unique across all folders.
- `SPEC-NN-<slug>.plan.md` — the `implementation-planner`'s plan, next to its spec; refers to the
  spec's `AC-n`.
- `<slug>.plan.md` — a plan for a small change that the user agreed to make without a spec; it quotes
  the user's request as `R1`, `R2`, … instead.
- `m*-*.md`, `hw*-*.md` — features before SPEC-01; spec and plan in one file, not renamed.

## Status

`draft` → `approved` (only after the user's explicit yes) → `implemented` (after `plan-verifier`
passes). Changing an approved or implemented spec returns it to `draft`. A spec that replaces an older decision
names it in `Supersedes`.

## Template

The section rules and the EARS patterns are in
[`.agents/agents/spec-creator.md`](../.agents/agents/spec-creator.md).

```markdown
# Spec: <feature> | Spec ID: SPEC-NN | Status: draft
Supersedes: <link, or —>

## Problem and why
## Goals / Non-goals
## User stories
## Acceptance criteria (EARS)
## Edge cases
## Non-functional
## Inputs (provenance)
## Untrusted inputs
## Design coverage
## [NEEDS CLARIFICATION]
```
