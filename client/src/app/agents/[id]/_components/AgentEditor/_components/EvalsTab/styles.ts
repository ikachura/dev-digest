import type { CSSProperties } from "react";

export const s = {
  // Positioned: hidden text inside a scrolling panel needs a positioned parent.
  root: { position: "relative", display: "flex", flexDirection: "column", gap: 20 } satisfies CSSProperties,
  actions: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 } satisfies CSSProperties,
  link: { display: "inline-flex", alignItems: "center", gap: 4, fontSize: 13 } satisfies CSSProperties,
  heading: { margin: "0 0 10px", fontSize: 14, fontWeight: 700 } satisfies CSSProperties,
  note: { margin: 0, fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  outcome: { marginBottom: 10 } satisfies CSSProperties,
  error: { marginBottom: 10, fontSize: 13, color: "var(--crit)" } satisfies CSSProperties,
} as const;
