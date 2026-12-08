<!--
Create in the UI → Skills → Add skill → Create:
  Name:        breaking-change
  Type:        rubric
  Description: Flag every removed, renamed or moved public route, field, parameter, enum value or exported symbol that existing clients use, unless the old one is kept working.
  Body:        everything below this comment
-->
# Breaking changes to the public contract

A public contract is anything a client you do not deploy together with this service can
call or read. Changing it in place breaks those clients on the next deploy.

## Flag
- A route removed, or its path / method changed (moving `/api/blog/comments` to
  `/api/comments` removes the old path).
- A request parameter, query key or body field renamed or removed, or made required.
- A response field renamed, removed or moved to another level of nesting.
- An enum value removed or renamed; a status code or error `code` changed.
- An exported function, type or constant of a published package removed or renamed.

## Not a breaking change
- Adding an optional request field, a new response field, a new route, a new enum value
  the client is not forced to handle.

## Good / bad
Bad — the old path disappears:
```ts
- app.post('/api/blog/add-comment', addComment);
+ app.post('/api/comments', addComment);
```
Good — the new path is added, the old one keeps working and is deprecated:
```ts
  app.post('/api/comments', addComment);
  app.post('/api/blog/add-comment', deprecated('2027-03-01', addComment));
```

## Report
- Old contract → new contract, and which callers break.
- Severity CRITICAL unless a compatibility path exists in the same PR.
