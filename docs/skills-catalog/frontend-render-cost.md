---
name: frontend-render-cost
description: "Flag React/Next.js client changes that measurably slow the UI — request waterfalls and refetch storms, re-render cascades from unstable context values or props, unvirtualized long lists, heavy work during render, whole-library imports. Backend code is out of scope."
type: custom
---
# Frontend render cost

The backend prompt covers DB, APIs and the event loop. This skill covers the browser:
what makes a page slow to load, janky to scroll, or chatty with the API.

## Applies only when
The diff changes client code: `.tsx`/`.jsx`, React hooks, Next.js pages/layouts, client
data-fetching. Otherwise this skill does not apply.

## Flag
- **Waterfalls:** a child fetches only after its parent's request resolves, when both
  inputs are known up front; sequential `await fetch` in a component or effect.
- **Refetch storms:** a query key built from a fresh object/array each render; `staleTime`
  0 on data that rarely changes, refetched on every mount/focus; polling with no stop
  condition; `useEffect` fetching on every render (missing or unstable deps).
- **Re-render cascades:** a context `value={{...}}` or callback created inline in a
  provider high in the tree; a large list item receiving a new inline object/function
  prop every render while wrapped in `memo` (memo is defeated).
- **Long lists:** rendering hundreds+ rows/cards without pagination or virtualization;
  a list without stable `key`s (index keys on a reorderable/filterable list).
- **Work during render:** sorting/filtering/parsing large arrays or markdown on every
  render without `useMemo`; `JSON.parse`/regex over big strings in render.
- **Bundle weight:** importing a whole library for one function (`import _ from
  'lodash'`, full icon packs, `moment`); a heavy chart/editor component loaded on first
  paint instead of `next/dynamic` / lazy.
- **Next.js specifics:** `"use client"` on a page or layout that could stay a server
  component, pulling its whole subtree into the client bundle; `<img>` for large images
  instead of `next/image`.

## Don't flag
- Micro-memoization (`useCallback` on a handler passed to a plain DOM element).
- Small, bounded lists (< ~50 items) and admin-only pages with tiny data.
- Lines the PR doesn't touch.

## Report
- State the mechanism and the trigger: how many items, how often it runs, which
  interaction gets slower.
- Severity: WARNING; CRITICAL only for a refetch loop or an unbounded list on a primary
  page. SUGGESTION for bundle-size wins under ~50 KB.
