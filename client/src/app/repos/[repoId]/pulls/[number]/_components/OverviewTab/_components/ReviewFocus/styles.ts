import type { CSSProperties } from "react";

export const s = {
  heading: { display: "inline-flex", alignItems: "center", gap: 8 } satisfies CSSProperties,
  empty: { margin: 0, fontSize: 13.5, lineHeight: 1.5, color: "var(--text-muted)" } satisfies CSSProperties,
  list: {
    display: "flex",
    flexDirection: "column",
    gap: 10,
    margin: 0,
    padding: 0,
    listStyle: "none",
  } satisfies CSSProperties,
  /** The reason stands next to the place, or under it when there is no room. */
  item: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "baseline",
    gap: "2px 12px",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  reason: {
    flex: "1 1 280px",
    minWidth: 0,
    fontSize: 13.5,
    lineHeight: 1.5,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
} as const;
