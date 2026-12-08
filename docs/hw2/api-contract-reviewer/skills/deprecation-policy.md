---
name: deprecation-policy
description: Flag public routes, fields or exports that are removed without a deprecation period; require them to be marked deprecated first (annotation, response header, docs, removal date) and removed only in a later major version.
type: rubric
---
# Deprecation policy

Removing something public in one step gives clients no time to migrate. Deprecate first,
remove later.

## Required for anything public that is going away
- Keep it working for at least one release after the replacement ships.
- Mark it: `@deprecated` JSDoc on exports and schema fields, a `Deprecation` /
  `Sunset` response header on routes, a note in the API docs / changelog.
- Name the replacement and the planned removal date or version.
- Remove it only in a major version (see semver-discipline).

## Flag
- A public route, field or export deleted in the same PR that introduces its replacement.
- `@deprecated` without a replacement or without a removal date.
- A deprecated item silently changed in behaviour while still advertised.

## Good / bad
Bad — silent removal:
```ts
- /** Author display name. */
- authorName: z.string(),
+ author: AuthorSchema,
```
Good — deprecated alongside the replacement:
```ts
  author: AuthorSchema,
  /** @deprecated Use `author.name`. Removed in v3 (2027-03-01). */
  authorName: z.string(),
```
```ts
reply.header('Deprecation', 'true').header('Sunset', 'Mon, 01 Mar 2027 00:00:00 GMT');
```

## Report
- What was removed or deprecated, what is missing (period, marker, replacement, date),
  and the fix. Severity WARNING; CRITICAL when the item is removed outright.
