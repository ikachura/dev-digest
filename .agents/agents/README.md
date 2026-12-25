# Agent registry

Agents of this repo. One file per agent; `.claude/agents` is a symlink to this folder. The rules for
using them are in root [`AGENTS.md`](../../AGENTS.md); each file's frontmatter is the source for its
model, effort and tools.

## Pipeline

```mermaid
flowchart TD
  R["researcher / brainstorm (optional)"] --> S["spec-creator"]
  S <-->|"questions, approval"| U["user"]
  S --> P["implementation-planner"]
  P <-->|"spec check, mode, approval"| U
  P <-->|"plan review"| X["model of another family"]
  P --> C["implementer-backend / implementer-frontend"]
  C --> V["architecture-reviewer + bug review"]
  V --> T["test-writer-backend / test-writer-frontend"]
  T --> L["live check by the main session"]
  L --> PV["plan-verifier"]
  PV --> D["doc-writer"]
```

The [`run-plan`](../skills/run-plan/SKILL.md) skill runs everything after the approved plan.
[`workflow-retro`](../skills/workflow-retro/SKILL.md) looks back at the run.

## Agents

| Agent | Answers | Writes | Model / effort |
|---|---|---|---|
| [`researcher`](researcher.md) | What is true here and on the web? | nothing | Sonnet / medium |
| [`brainstorm`](brainstorm.md) | Which approach is best? | nothing | Opus |
| [`spec-creator`](spec-creator.md) | What do we build, and why? | one spec in one `specs/` folder (hook) | Opus / high |
| [`implementation-planner`](implementation-planner.md) | How, and in what order? | nothing; the caller saves the plan | Opus / high |
| [`implementer-backend`](implementer-backend.md) | — | its unit's files in `server/`, `reviewer-core/`, `mcp/` | Opus / medium |
| [`implementer-frontend`](implementer-frontend.md) | — | its unit's files in `client/` | Opus / medium |
| [`architecture-reviewer`](architecture-reviewer.md) | Does the change respect our written boundaries? | nothing (hook) | Sonnet / high, Opus for risky diffs |
| [`test-writer-backend`](test-writer-backend.md) | Does the behaviour hold? | test files | Sonnet / low |
| [`test-writer-frontend`](test-writer-frontend.md) | Does the user see the right thing? | test files | Sonnet / low |
| [`plan-verifier`](plan-verifier.md) | Is every item of the spec and plan done? | nothing (hook) | Sonnet / medium |
| [`doc-writer`](doc-writer.md) | How does it work now? | Markdown docs | Sonnet / low |
