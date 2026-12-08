<!--
Create in the UI → Skills → Add skill → Create:
  Name:        response-schema
  Type:        rubric
  Description: Flag changes to the shape of a response — field types, nullability, optional vs required, nesting, array vs object, date and number formats — that a typed client would not parse.
  Body:        everything below this comment
-->
# Response schema changes

Clients parse responses against a schema (generated types, Zod, mobile models). A shape
change that still "returns the data" can crash a client that validates strictly.

## Flag
- A field's type changed (`id: number` → `id: string`, `price: number` → `"12.50"`).
- A field became nullable or optional, or a nullable field started to be omitted.
- An object became an array (or the reverse), or a list moved under a new key
  (`items` → `data.items`).
- A date format changed (ISO string → epoch number), units changed (cents → euros).
- The schema and the handler disagree: the handler returns a field the schema drops,
  or the schema promises a field the handler no longer sets.

## Good / bad
Bad — type and nullability change in place:
```ts
- author: z.object({ id: z.number(), name: z.string() }),
+ author: z.object({ id: z.string(), name: z.string().nullable() }),
```
Good — additive: the new field is optional, the old one stays:
```ts
  author: z.object({ id: z.number(), name: z.string(), uuid: z.string().optional() }),
```

## Report
- The field path, old shape → new shape, and how a strict client fails.
- Severity CRITICAL for a type / nullability / nesting change on an existing field;
  SUGGESTION for an additive field without docs.
