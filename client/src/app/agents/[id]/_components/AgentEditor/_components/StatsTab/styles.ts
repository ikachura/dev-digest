import type { CSSProperties } from "react";

export const s = {
  // Positioned: hidden text inside a scrolling panel needs a positioned parent.
  root: { position: "relative", display: "flex", flexDirection: "column", gap: 20 } satisfies CSSProperties,
  content: { display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
  pair: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(360px, 100%), 1fr))",
    gap: 16,
  } satisfies CSSProperties,
  note: { margin: 0, fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
