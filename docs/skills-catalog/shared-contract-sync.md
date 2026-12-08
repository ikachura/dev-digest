---
name: shared-contract-sync
description: "DevDigest repo only: when the diff touches `server/src/vendor/shared/**` or `client/src/vendor/shared/**`, flag any contract changed on one side but not identically on the other, and consumers broken by a renamed, removed or newly required field. Ignore PRs that touch neither path."
type: convention
---
# Shared contract sync (DevDigest)

`@devdigest/shared` (Zod contracts + port interfaces) lives in two places:
`server/src/vendor/shared` is **canonical**, `client/src/vendor/shared` is a **byte-identical
copy**, and `reviewer-core` imports the server copy. There is no package publish — a
change that lands on one side only compiles fine and breaks at runtime.

## Applies only when
The diff touches a file under `server/src/vendor/shared/` or `client/src/vendor/shared/`.
Otherwise this skill does not apply — return nothing for it.

## Flag
- A file changed under one `vendor/shared` tree while the same path in the other tree is
  unchanged or changed differently. Name both paths.
- A change made only in the client copy — the client is never the source of truth.
- A field renamed, removed, or made required (`.optional()` dropped, `.nullish()` →
  required) without updating its users in the diff: server routes/services that build the
  object, client hooks/components that read it, test fixtures.
- An `enum` value removed or renamed while existing rows or seed data may still hold it.
- A runtime (value) import added in `client/` from the `@devdigest/shared` barrel instead
  of the contract file (`@devdigest/shared/contracts/<file>`) — Next's webpack can't
  resolve the barrel's `.js` re-exports and every page 500s. Type-only imports are fine.

## Don't flag
- Formatting-only changes made identically on both sides.
- New optional fields that no consumer reads yet.

## Report
- Severity: CRITICAL when the two copies diverge or a required field breaks a consumer
  in the diff; WARNING for a missing fixture/seed update.
- Fix: edit the server copy, then `cp -R server/src/vendor/shared/. client/src/vendor/shared/`
  and run `scripts/check-shared-sync.sh`.
