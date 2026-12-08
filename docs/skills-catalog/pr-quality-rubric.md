---
name: pr-quality-rubric
description: "Evaluate the PR across correctness, security, tests and scope; report a finding only when the issue is worth the author's time — aim for at most 5 high-signal findings."
type: rubric
---
# PR Quality Rubric

Evaluate the pull request against the following dimensions. For each, return a
finding only when the issue is **worth the author's time** — aim for 5 high-signal
findings, not 50.

## Correctness
- Does the change do what the PR description claims?
- Are edge cases (empty input, nulls, concurrency) handled?

## Security
- Any secrets, tokens, or credentials in the diff?
- Untrusted input reaching a sink (SQL, shell, fetch)?

## Tests
- New branches covered by assertions?
- Are tests meaningful (not just snapshot churn)?

## Scope
- Does the diff stay within the stated intent?
- Flag out-of-scope changes separately rather than blocking.

## Signal over volume
- Merge duplicates: one finding per root cause, listing every affected line.
- Skip what a linter or formatter would catch.
- If more than 5 issues qualify, keep the 5 with the highest impact and mention the
  rest in one sentence of the summary.
