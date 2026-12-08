---
name: no-then-chains
description: "House rule: flag new `.then()`/`.catch()` promise chains in TypeScript/JavaScript and ask for `async`/`await` with `try`/`catch` instead; don't flag untouched code."
type: convention
---
# No .then() chains (house rule)

This codebase writes asynchronous code with `async`/`await`. Promise chains hide error
paths and make control flow hard to follow.

## Flag
- New or modified code that uses `.then(...)`, `.catch(...)` or `.finally(...)` on a promise
  where the enclosing function could be `async`.
- Nested `.then()` inside `.then()` — always flag, it usually loses errors.
- A `.then()` chain without a terminal `.catch()` — note the unhandled rejection.

## Don't flag
- Lines the PR does not touch.
- `Promise.all` / `Promise.allSettled` / `Promise.race` themselves (await them instead of chaining).
- A deliberate fire-and-forget like `void task().catch(log)` when the comment or context
  says the result is intentionally not awaited.
- Library APIs that require a thenable or callback style.

## Report
- Severity: SUGGESTION (style rule), WARNING if the chain swallows or misses an error.
- Show the `async`/`await` rewrite of the flagged lines in the fix.
