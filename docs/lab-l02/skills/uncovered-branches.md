<!--
Create in the UI → Skills → Add skill → Create:
  Name:        uncovered-branches
  Type:        rubric
  Description: Flag every branch the PR adds or changes (if/else, switch, ternary, early return, catch) that no test in the diff executes; name the branch and the input that reaches it.
  Body:        everything below this comment
-->
# Uncovered branches

For every production function the PR adds or changes, list its branches and check
that a test in the diff executes each one.

## What counts as a branch
- `if` / `else if` / `else`, including the implicit "condition is false" path of an `if` without `else`.
- Every `case` of a `switch`, and the `default`.
- Ternaries `a ? b : c` and short-circuits `a && b()`, `a ?? b` where `b` has an effect.
- Early `return` / `throw` guards.
- `catch` blocks and `.catch()` handlers — the error path.
- Optional chaining that skips a call (`obj?.save()`).

## How to check
1. For each branch, find a test that drives execution into it: look at the inputs and
   mocks the test sets up.
2. A test that only asserts the happy path does not cover the error branch, even if it
   calls the same function.
3. A branch reached only by a test that asserts nothing about its result is NOT covered.

## Report
- One finding per uncovered branch (group branches of one guard clause).
- Name the line, the condition, and the concrete input that would reach it.
- Suggest the test: input → expected result or expected error.
- Severity: CRITICAL if the branch handles errors, money, auth or data loss; otherwise WARNING.
