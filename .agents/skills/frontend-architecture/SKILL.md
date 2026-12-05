---
name: frontend-architecture
description: Where code goes in the DevDigest client (Next.js 15 App Router + React 19 + TanStack Query) — folder layout, how to split components, where constants, helpers, utils, types, hooks, data access and business logic live, the Server/Client boundary, and allowed imports. Use when creating or moving a component, page, hook, helper or constant in client/, when a file grows too big, or when reviewing client code for structure.
---

# Frontend Architecture (client/)

Answers "where does this code go?" for `client/`. Code-level rules live in other skills:
`react-best-practices` (React patterns), `next-best-practices` (Next.js APIs),
`react-testing-library` (tests). Sources and rationale: [README.md](README.md).

Two principles decide almost everything:
1. **Colocate** — place code as close as possible to where it's used; move it up only when
   a second place needs it.
2. **Dependencies flow one way** — shared → feature → route. Never sideways or upward.

## 1. Folder map

```
client/src/
├── app/                      ROUTES. page.tsx stays thin: read params, compose views.
│   └── <route>/
│       ├── page.tsx · layout.tsx · loading.tsx · error.tsx
│       ├── _components/<Name>/    UI used only by this route (and its children)
│       ├── constants.ts · helpers.ts · styles.ts   used only by this route
│       └── [param]/…              nested route, same rules
├── components/<area>/        UI shared by 2+ routes (findings, diff-viewer, app-shell…)
├── lib/
│   ├── api.ts                THE only fetch wrapper (base URL, errors)
│   ├── hooks/<domain>.ts     TanStack Query hooks per API domain (core, agents, reviews…)
│   ├── format.ts, …          app-wide pure helpers (formatting, URLs, labels)
│   └── providers.tsx, theme.tsx, toast.tsx   app-wide providers/singletons
├── vendor/ui/                @devdigest/ui primitives — reuse before creating UI
├── vendor/shared/            @devdigest/shared Zod contracts (COPY of server's)
├── i18n/ + ../messages/en/   next-intl config + strings
└── test/                     test setup only; tests sit next to their code
```

`_` folders are private (never routable); route groups `(name)` organise without changing
the URL. A route is public only when it has `page.tsx` / `route.ts`.

## 2. Where does X go? (decision table)

| You are adding… | Put it in… | Move it when… |
|---|---|---|
| UI used by one route | `app/<route>/_components/<Name>/` | a 2nd route needs it → `components/<area>/` |
| UI used by one component | sub-folder `<Name>/_components/<Child>/` or a private file in `<Name>/` | another component needs it → sibling level or `components/` |
| UI used by 2+ routes | `components/<area>/<Name>/` | — |
| Generic visual primitive (button, modal, table) | check `@devdigest/ui` first; add there only if truly generic | — |
| Constant used by one component | `<Name>/constants.ts` | shared by the route → `app/<route>/constants.ts` |
| Pure function used by one component | `<Name>/helpers.ts` | used elsewhere → nearest common parent, then `lib/` |
| App-wide pure helper (formatting, URLs) | `lib/<topic>.ts` (e.g. `format.ts`) | — |
| Generic, project-agnostic util | `lib/<topic>.ts` — no `utils/` grab-bag | — |
| Type used by one component | in the component file or `<Name>/types.ts` | — |
| API request/response type | `@devdigest/shared` contract (server first, then copy) | — |
| Server data fetch / mutation | hook in `lib/hooks/<domain>.ts` via `api.ts` | — |
| Non-data stateful logic (keyboard, popover position) | custom hook next to its only user (`<Name>/use<Thing>.ts`) | reused → `lib/hooks/` |
| Styles | `<Name>/styles.ts` | — |
| User-visible text | `messages/en/<area>.json` via `useTranslations` | — |
| Test | `<Name>/<Name>.test.tsx` next to the code | — |
| Feature notes | `README.md` inside the folder, not a mirrored `docs/` tree | — |

**Business logic:** real rules (scoring, verdicts, permissions, selection of "latest"
review) belong to `server/`. The client only formats and derives for display. When the
client MUST mirror a server rule, keep it in one pure, tested module and say so in a
comment pointing to the server file (example: `components/findings/summary.ts` mirrors
`server/src/modules/pulls/routes.ts`).

## 3. Component folder

```
<Name>/
├── <Name>.tsx          component (one exported component; private sub-parts allowed)
├── <Name>.test.tsx     RTL test
├── index.ts            export { <Name> } from "./<Name>";   — named re-export only
├── styles.ts           optional
├── constants.ts        optional
├── helpers.ts          optional — pure functions, unit-testable, no React
├── use<Thing>.ts       optional — hook used only here
└── _components/<Child>/   optional — children used only by <Name>
```

- Import a component through its folder (`./_components/AgentCard`), never its internals.
- `index.ts`: explicit named re-exports; no `export *`, no default + wildcard mix (breaks
  in App Router). Don't add barrels that aggregate many unrelated modules.
- Nest at most ~2 `_components` levels; deeper means the parent does too much → split it.

## 4. When to split a component

Split when any is true: it does more than one job; it's > ~150–200 lines; a part has its
own state or effects; a part is reused; the JSX has independent sections (header, list,
footer); a test needs to target a piece in isolation.

How:
- Let the data model drive the split — one component per piece of data.
- Keep state minimal: don't store what you can derive from props/state; compute it in render.
- Put state in the closest common owner of all readers; don't hoist "just in case".
- Data/logic in a hook, rendering in the component (hooks replaced container components).
- Prefer composition (`children`, explicit variant components) over boolean-prop sprawl.

## 5. Hooks

- Data hooks: one file per API domain in `lib/hooks/`; every request goes through `api.ts`.
- New queries: define keys generic → specific (`["pulls", repoId]`, `["pull", prId]`);
  for a new domain prefer a key factory / `queryOptions` factory so hooks, prefetch and
  invalidation share one definition. Don't rewrite existing inline keys just for style.
- Invalidate by prefix; for derived list data that may be off-screen use
  `refreshPullsLists(qc)` (`refetchType: "all"`) — see client/INSIGHTS.md.
- Custom hooks hide *how* and express *intent* (`useOnlineStatus`, not `useMount`).
  Name with `use` only if it calls hooks; otherwise it is a helper (`getSorted`).
  No lifecycle wrappers (`useMount`, `useEffectOnce`). Hooks share logic, not state.
- Don't wrap a single `useState`/`useQuery` in a hook unless it adds real behaviour.

## 6. Server vs Client components

- `page.tsx` / `layout.tsx` are Server Components by default; most interactive views here
  are Client Components (`"use client"` at the top, above imports).
- Push `"use client"` as low as possible — onto the interactive leaf, not the whole page.
- Server UI can go inside a client wrapper via `children`; props crossing the boundary
  must be serializable.
- Providers (Query, theme, toast) are client components in `lib/providers.tsx`, wrapping
  `{children}` as deep as practical.
- Only `NEXT_PUBLIC_*` env vars reach the browser. If client code ever needs secrets or
  direct DB access, that's a server module with `import "server-only"` — normally it
  belongs in `server/` instead.

## 7. Import rules

- Allowed: `app/**` → `components/**`, `lib/**`, `vendor/**`;
  `components/**` → `lib/**`, `vendor/**`; `lib/**` → `vendor/**`.
- Forbidden: `components/` or `lib/` importing from `app/`; one route's `_components`
  importing another route's `_components` (promote to `components/` instead);
  `vendor/` importing app code; network calls outside `lib/` (`fetch` only in
  `lib/api.ts`; SSE `EventSource` only in `lib/hooks/*`, e.g. `reviews.ts`).
- Contracts: import types from `@devdigest/shared`; change both copies (server canonical).

## 8. Checklist (before finishing a client change)

- [ ] Every new file is at the lowest level that serves all its users.
- [ ] Nothing reaches into another component's internals or another route's `_components`.
- [ ] No new `utils/` dump, no duplicate of a `@devdigest/ui` primitive.
- [ ] Data access only via `lib/hooks/*` → `api.ts`; strings via next-intl.
- [ ] `"use client"` only where interactivity is needed.
- [ ] Tests colocated; pure helpers have unit tests.
