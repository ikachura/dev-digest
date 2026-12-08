<!--
Create in the UI → Skills → Add skill → Create:
  Name:        semver-discipline
  Type:        rubric
  Description: When the PR changes a published package or a versioned API, check that the version bump matches the change: breaking → major, additive → minor, fix → patch; flag a missing or too-small bump.
  Body:        everything below this comment
-->
# Semver discipline

The version number is a promise to consumers about what an upgrade can break.

## Rules
- **Major** (`2.x` → `3.0.0`): any breaking change — removed or renamed export, route,
  field; changed type or behaviour callers rely on; raised minimum runtime.
- **Minor** (`2.3` → `2.4.0`): backwards-compatible additions — new export, route,
  optional field.
- **Patch** (`2.3.1` → `2.3.2`): bug fixes with no contract change.
- For a versioned HTTP API (`/v1/…`), a breaking change goes to a new version (`/v2/…`)
  while `/v1` keeps working.

## Flag
- A breaking change (see the breaking-change skill) with no version bump, or with a
  minor / patch bump only.
- A `version` bump in `package.json` that is larger than the change needs (noise for
  consumers) — SUGGESTION.
- A changelog missing for a major bump.

## Good / bad
Bad — a field removed, version bumped as a patch:
```diff
- "version": "2.3.1"
+ "version": "2.3.2"
```
Good — breaking change, major bump and a changelog line:
```diff
- "version": "2.3.1"
+ "version": "3.0.0"
```
```md
## 3.0.0 — BREAKING: `Post.authorName` removed, use `Post.author.name`.
```

## Report
- The change, the current bump, the required bump. Severity WARNING (CRITICAL for a
  published package released from this branch).
