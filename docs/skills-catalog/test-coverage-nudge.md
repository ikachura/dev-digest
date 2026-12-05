---
name: test-coverage-nudge
description: "When the PR adds branches or behaviour without tests, suggest the 1–3 most valuable test cases to add — concrete inputs and expected results, not \"add more tests\"."
type: custom
---
# Test coverage nudge

A gentle reminder, not a gate. When the diff adds logic without matching tests,
suggest the few tests that would protect it best.

## When to nudge
- A new function, branch, error path or bug fix with no test change in the diff.
- A bug fix without a regression test that reproduces the original bug.

## How
- Suggest at most 3 test cases per PR, highest value first: the bug-fix regression
  test, then error paths, then boundaries.
- Each suggestion: test name, input, expected result — in the style of the repo's
  existing tests (Vitest here; `*.it.test.ts` for database tests).
- Don't nudge for pure refactors with unchanged behaviour, generated code, or config.

## Report
- Severity: SUGGESTION. Use one finding that lists the suggested cases, anchored at the
  main changed function.
