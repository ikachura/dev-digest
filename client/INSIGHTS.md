# client — Insights

Append-only: add entries, never rewrite; correct with a new dated entry.
Entry format: `- YYYY-MM-DD — <insight> (<file:line>)`. Written via /engineering-insights.

## What Works

## What Doesn't Work
- 2026-11-22 — `qc.invalidateQueries(["pulls"])` after a run / accept / dismiss does NOT refetch an INACTIVE (off-screen) query — it only marks it stale, so returning to the PR list renders the old Cost/Findings and swaps them ~1s later (visible flicker). Use `refreshPullsLists(qc)` (`refetchType: "all"`) for derived list data (src/lib/hooks/core.ts:111)

- 2026-12-05 — A RUNTIME import (zod schema/enum) from the `@devdigest/shared` barrel breaks `next dev` with "Can't resolve './contracts/findings.js'" (the barrel re-exports with `.js` specifiers; vitest and tsc resolve them, Next's webpack does not) — every page 500s. Type-only imports are fine; for values import the contract file directly: `@devdigest/shared/contracts/knowledge` (src/app/skills/helpers.ts:1)
- 2026-12-11 — Running a second `next dev` from the same `client/` folder (e.g. a hermetic stack on :3100 next to the dev web on :3000): both share `client/.next`, so compiled chunks get mixed and the page calls the OTHER stack's `NEXT_PUBLIC_API_BASE` ("Cannot reach … :3001"). Run the extra web from a copy of `client/` (rsync without `node_modules`/`.next`, symlink `node_modules`) so it has its own `.next` (client/next.config.mjs:5)
- 2026-12-11 — Gating a loaded view on `query.isError || !data`: TanStack Query keeps the last `data` when a BACKGROUND refetch fails but flips `isError` to true, so the loaded card vanished behind "Couldn't load" after a window refocus. Show the load error only when `!data` (first load failed); keep the stale data otherwise (src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/IntentCard/IntentCard.tsx:62)
- 2026-12-24 — Waiting for a background job with `refetchInterval` plus a `setTimeout` deadline in a component: polling stops in a hidden tab while the deadline runs, and unmounting loses the wait. Use a plain async loop started by the click, with its phase in the QueryClient cache (src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/BlastCard/_components/IndexNotice/useIndexRebuild.ts)
- 2026-12-25 — `invalidateQueries` right after a mutation while the affected query is still on its FIRST load: the running request is kept, and its answer may be older than the change. Cancel first, then invalidate; and wait for a pending optimistic save of the same data, or the refetch brings the old list back (src/lib/hooks/project-context.ts, `refetchFresh`)

## Codebase Patterns
- 2026-11-22 — `FindingCard` reads `defaultExpanded` only on mount (`useState(defaultExpanded)`), and cards are keyed by `f.id`; after filtering, the new first card stays collapsed unless the filter is part of the key — `key={`${severity ?? "all"}:${f.id}`}` (src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel/FindingsPanel.tsx:90)
- 2026-11-22 — Floating UI over the PR list must render through a portal with `position: fixed`: the list container has `overflow: hidden` (src/app/repos/[repoId]/pulls/styles.ts:29). A capture-phase `scroll` listener on window also fires for the popover's OWN list — ignore events whose target is inside the panel, add `overscroll-behavior: contain`, and reposition on page scroll instead of closing (src/components/findings/FindingsPopover/FindingsPopover.tsx:99)
- 2026-11-22 — PR-list Findings/Score and the popover must use the SAME selection rule as the server: latest `review` per agent, ties on equal `created_at` broken by the larger id, dismissed excluded — `summary.ts` mirrors `pulls/routes.ts`; change both together (src/components/findings/summary.ts:41)
- 2026-12-08 — Scrolling lists (skills, agents) have `overflow: auto` and no top padding, so an item scrolled to the top touches the clip edge: any OUTER ring/shadow on it (`box-shadow: 0 0 0 2px`) is cut along the top and looks like a broken border. Draw item highlights `inset` (src/app/globals.css:69)
- 2026-12-08 — Locking a modal's height to one tab's measured height: floor the rect (`Math.floor(getBoundingClientRect().height)`) — a fractional min-height makes the modal body overflow by <1px and shows a stray scrollbar on the other tabs; the wrapper also needs `display: flow-root` or child margins collapse through it (~4px off) (src/app/skills/_components/AddSkillModal/AddSkillModal.tsx:47)
- 2026-12-10 — `@devdigest/ui` `Button` draws its `active` state only for `kind="tertiary"`; `ghost` (and the others) ignore `active`, so a segmented toggle built from ghost buttons shows no selected option. Use `tertiary` + `aria-pressed` (src/vendor/ui/primitives/Button.tsx:53)
- 2026-12-10 — Anything `position: sticky` inside the PR detail page slides under `PrDetailHeader` (itself sticky `top:0`, height varies with title wrap). Use `top: var(--pr-header-h, 0px)`: `page.tsx` measures the header with a ResizeObserver and publishes the variable on the content wrapper (src/app/repos/[repoId]/pulls/[number]/page.tsx:38)
- 2026-12-25 — `Markdown` renders bare tags and the base reset removes heading sizes and list markers: put the class `dd-doc-md` on its direct parent wherever a whole document is shown (src/app/globals.css)
- 2026-12-25 — A visually hidden element (`srOnly`, `position: absolute`) inside a scrolling panel makes the WHOLE page scroll into empty space when no ancestor inside that panel is positioned: its containing block is `body`, so a long list pushes the document down. Give the panel's wrapper `position: "relative"`; `AppFrame`'s `<main>` has it as a fallback for pages it scrolls. jsdom has no layout, so tests do not see it: check `document.documentElement.scrollHeight === innerHeight` in the browser with a long list (src/components/project-context/ContextDocumentsPanel/_components/PanelFrame/styles.ts, src/vendor/ui/shell/AppFrame.tsx)

## Tool & Library Notes
- 2026-11-22 — In the Claude Code browser pane `document.hasFocus()` is false, so `el.focus()` fires no focus events; verify focus-driven UI by dispatching `focusin`/`focus` (React's `onFocus` listens to `focusin`) or rely on the RTL test (src/components/findings/FindingsPopover/FindingsPopover.test.tsx)
- 2026-12-08 — next-intl `format.relativeTime(date)` without a `now` throws/logs `ENVIRONMENT_FALLBACK` (no global `now` configured in this app) — pass it explicitly: `format.relativeTime(date, new Date())` (src/app/repos/[repoId]/conventions/_components/ConventionsView/ConventionsView.tsx:57)

## Recurring Errors & Fixes
- 2026-11-22 — Pre-existing React warning "Updating borderColor borderLeftColor" whenever a card's focus changes (j/k or filter): `FindingCard/styles.ts` mixes the `borderColor` shorthand with `borderLeftColor`; not fixed in HW1 (task forbids touching FindingCard) — fix by using per-side longhands (src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/styles.ts:10)

## Session Notes
- 2026-11-22 — HW1 severity counters + iteration 2 (Timeline/PR-list severity icons with popover, Score aligned with Findings). `/engineering-insights` did NOT trigger on its own during the session; invoked manually at Completion (specs/hw1-severity-counters.md)
- 2026-12-08 — HW2 Conventions page (`/repos/:repoId/conventions`, cards with accept/reject/edit, CreateSkillModal with per-convention checkboxes) + sidebar entry (specs/hw2-conventions-extractor.md)
- 2026-12-08 — HW2 follow-up: Add Skill modal (Manual / From file / Import from URL), skill prompt-injection tripwire UI (red alert, banner + details modal, card mark, locked agent toggles), output-guard note in the trace drawer (specs/hw2-skill-injection-check.md)
- 2026-12-10 — HW03 Smart Diff on the Files changed tab: role groups (collapsible, sticky), Smart/Original order, findings inline in the diff (bar + label + FindingComment, not-in-patch block, file dot), `useSmartDiff` invalidated with reviews (specs/hw03-smart-diff.md)
- 2026-12-11 — M3 self-review follow-ups (ikachura/dev-digest#7): IntentCard keeps data on refetch failure, risk-kind screen-reader text, `DriftHint` folder, `PrIntentResponse.error.code` enum (specs/m3-intent-layer.md)
- 2026-12-24 — HW04 Blast radius card on the Overview tab: tree, hand-written SVG graph (`layout.ts`), index states, rebuild button (specs/hw04-blast-radius.md)
- 2026-12-25 — SPEC-01: shared documents panel for the agent and skill Context tabs, `/repos/:repoId/context`, sizes and skips in the trace drawer, `useOrderedIds` shared with the Skills tab (specs/SPEC-01-project-context-folder.md)
- 2026-12-25 — SPEC-02: `/repos/:repoId/onboarding`, five cards, polling hook that lets every open tab follow a generation (specs/SPEC-02-onboarding-generator.md)

## Open Questions
