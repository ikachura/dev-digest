# frontend-architecture

Agent skill: "where does this code go?" for `client/` (Next.js 15 App Router + React 19 +
TanStack Query). The rules are in [SKILL.md](SKILL.md); this file records why and from where.

## Decisions
- **Base: Bulletproof React** ideas (shared → feature → route, colocate, promote on 2nd use),
  adapted to what `client/` already does: routes in `app/` with private `_components/`,
  shared UI in `components/<area>/`, data hooks in `lib/hooks/`, one `api.ts`.
  We did NOT introduce a `src/features/` folder — route folders play that role today.
- **FSD** is a reference for import direction and public APIs only, not adopted wholesale.
- **Barrels:** a component's own `index.ts` with explicit named re-exports is fine
  (Comeau, Wieruch); no `export *` aggregators (Bulletproof React, FSD — tree-shaking,
  cycles; wildcard + default breaks in App Router).
- **helpers vs utils:** we use `helpers.ts` (project-specific, next to its user) and
  `lib/<topic>.ts` for app-wide ones; no generic `utils/` grab-bag (Kent C. Dodds).
- **Query keys:** generic → specific arrays; key/`queryOptions` factories for NEW domains
  (TkDodo, TanStack). Existing inline keys stay — no style-only rewrite.
- **Business logic** lives in `server/`; Next.js Data Access Layer guidance is reference only.
- **Lint enforcement** (`eslint-plugin-boundaries` / `import/no-restricted-paths`) is a
  possible follow-up; deps can't be installed on the author's machine yet.

## Sources
Core sources (1–3, 7, 8, 11–14, 18, 19) were read in full on 2026-12-05 for SKILL.md;
the rest are from search snippets. Next.js pages pinned to v15 where a version page exists.

Legend: **official** = framework/library docs · **author** = recognised practitioner ·
**skill** = existing agent skill to borrow from · **tool** = enforcement.

## Next.js (official)

| # | Source | Answers |
|---|--------|---------|
| 1 | [Project structure and organization (v15)](https://nextjs.org/docs/15/app/getting-started/project-structure) | `src/`, route groups `(group)`, private `_folders`, 3 organisation strategies (outside `app`, inside `app`, split by feature/route) |
| 2 | [Colocation](https://nextjs.org/docs/app/building-your-application/routing/colocation) | files in `app/` are safe to colocate; only `page` / `route` become public |
| 3 | [Server and Client Components (v15)](https://nextjs.org/docs/15/app/getting-started/server-and-client-components) | where `"use client"` goes, interleaving via `children`, serializable props, where providers live |
| 4 | [Server and client boundary](https://nextjs.org/docs/app/guides/server-and-client-boundary) | what crosses the boundary and why passed Server Components stay out of the client bundle |
| 5 | [Composition patterns](https://nextjs.org/docs/app/building-your-application/rendering/composition-patterns) | Server/Client composition recipes |
| 6 | [Data security (v15)](https://nextjs.org/docs/15/app/guides/data-security) · [blog: Security in Server Components & Actions](https://nextjs.org/blog/security-nextjs-server-components-actions) | Data Access Layer, DTOs, `server-only` — where server-side logic goes (secondary for us) |

## React (official)

| # | Source | Answers |
|---|--------|---------|
| 7 | [Thinking in React](https://react.dev/learn/thinking-in-react) | splitting UI into components, where state lives |
| 8 | [Reusing Logic with Custom Hooks](https://react.dev/learn/reusing-logic-with-custom-hooks) | when to extract a hook; hooks share logic, not state |
| 9 | [You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect) | derived data and logic outside effects |
| 10 | [Keeping Components Pure](https://react.dev/learn/keeping-components-pure) | pure render/helpers vs side effects |

## Data layer — TanStack Query

| # | Source | Answers |
|---|--------|---------|
| 11 | [`queryOptions` reference](https://tanstack.com/query/latest/docs/framework/react/reference/functions/queryOptions) (official) | one definition reused by hooks, prefetch, invalidation |
| 12 | [TkDodo — The Query Options API](https://tkdodo.eu/blog/the-query-options-api) (author) | where query options live |
| 13 | [TkDodo — Effective React Query Keys](https://tkdodo.eu/effective-react-query-keys) (author) | key factories, colocating keys per feature |

## Architecture methodologies (author)

| # | Source | Answers |
|---|--------|---------|
| 14 | [Bulletproof React — project structure](https://github.com/alan2207/bulletproof-react/blob/master/docs/project-structure.md) | `src/features/*`, `app` layer, shared `components/hooks/lib/utils/types`, one-way imports; repo has a Next.js App Router variant |
| 15 | [Feature-Sliced Design](https://feature-sliced.design/) · [docs repo](https://github.com/feature-sliced/documentation) | layers / slices / segments (`ui`, `model`, `api`, `lib`, `config`), imports only downward, public API per slice, Next.js guide |
| 16 | [Robin Wieruch — React Folder Structure](https://www.robinwieruch.de/react-folder-structure/) | evolving a structure as the app grows |
| 17 | [Robin Wieruch — Feature-based architecture](https://www.robinwieruch.de/react-feature-architecture/) | decoupled features with their own components and data fetching |
| 18 | [Josh Comeau — Delightful React File/Directory Structure](https://www.joshwcomeau.com/react/file-structure/) | component folder `Name.tsx` + `Name.helpers.ts` + `Name.types.ts` + `index.ts`; counter-view "by function, not feature" |
| 19 | [Kent C. Dodds — Colocation](https://kentcdodds.com/blog/colocation) · [State Colocation](https://kentcdodds.com/blog/state-colocation-will-make-your-app-faster) | "place code as close to where it's relevant as possible" |
| 20 | [patterns.dev — Container/Presentational](https://www.patterns.dev/react/presentational-container-pattern) | hooks replace containers; presentational components stay pure. ⚠ 2026-12-05: domain did not resolve from this machine (DNS) — recheck before relying on it |

## Agent skills to borrow from (skill)

| # | Source | Answers |
|---|--------|---------|
| 21 | [vercel-labs/agent-skills — react-best-practices](https://github.com/vercel-labs/agent-skills/tree/main/skills/react-best-practices) | performance rules; how a large rule set is structured for agents |
| 22 | [vercel-labs/agent-skills — composition-patterns](https://github.com/vercel-labs/agent-skills) | compound components, no boolean-prop sprawl, explicit variants |
| 23 | [vercel-labs/next-skills — next-best-practices](https://github.com/vercel-labs/next-skills) | already installed here as `next-best-practices`; reference, don't duplicate |

## Enforcement (tool)

| # | Source | Answers |
|---|--------|---------|
| 24 | [eslint-plugin-boundaries](https://github.com/javierbrea/eslint-plugin-boundaries) | lint rules for "features don't import each other", "app → features → shared" |
