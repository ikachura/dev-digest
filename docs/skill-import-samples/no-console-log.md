---
name: no-console-log
description: Flag console.log / console.debug left in production code; tests and scripts are fine.
type: convention
---

# No console.log in production code

Apply to changed files under `src/` (not `test/`, `scripts/`, `*.test.*`).

## Flag
- New `console.log(...)` / `console.debug(...)` calls.
- Commented-out `// console.log(...)` lines added by the PR.

## Do not flag
- `console.error` / `console.warn` inside an error handler.
- Logging through the project's logger (`logger.info`, `req.log.*`).

## Severity
- `minor` by default; `major` when the logged value may hold a token, password or user data.

## Example finding
> `src/api/users.ts:42` — `console.log(user)` prints the whole user object (email, hashed password) to stdout. Use `req.log.debug({ userId: user.id })` instead.
