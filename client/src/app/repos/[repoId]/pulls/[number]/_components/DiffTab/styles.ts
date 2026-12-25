import type { CSSProperties } from "react";

export const s = {
  headerRight: { display: "flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
  stat: { marginLeft: 10, letterSpacing: 0, textTransform: "none" } satisfies CSSProperties,
  add: { color: "var(--code-add-text)" } satisfies CSSProperties,
  del: { color: "var(--code-del-text)" } satisfies CSSProperties,
  hint: { margin: "-6px 0 14px", fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
  groups: { display: "flex", flexDirection: "column", gap: 20 } satisfies CSSProperties,
  skeletons: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  errorNote: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    marginBottom: 12,
    fontSize: 12.5,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  /** "File not in this PR's diff" at the top of the tab; gets the focus. */
  notInDiff: {
    display: "flex",
    alignItems: "flex-start",
    gap: 10,
    marginBottom: 18,
    padding: "12px 14px",
    border: "1px solid var(--border)",
    borderRadius: 7,
    background: "var(--bg-elevated)",
    fontSize: 13,
    // Stays below the sticky PR header, with the page's own gap.
    scrollMarginTop: "calc(var(--pr-header-h, 0px) + 24px)",
  } satisfies CSSProperties,
  notInDiffIcon: { color: "var(--warn)", flexShrink: 0, marginTop: 2 } satisfies CSSProperties,
  notInDiffText: { display: "flex", flexDirection: "column", gap: 4, minWidth: 0 } satisfies CSSProperties,
  notInDiffTitle: { fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  notInDiffPath: { color: "var(--text-secondary)", overflowWrap: "anywhere" } satisfies CSSProperties,
  srOnly: {
    position: "absolute",
    width: 1,
    height: 1,
    padding: 0,
    margin: -1,
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
    border: 0,
  } satisfies CSSProperties,
} as const;
