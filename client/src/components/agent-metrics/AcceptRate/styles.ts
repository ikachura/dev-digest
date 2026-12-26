import type { CSSProperties } from "react";

export const s = {
  root: { display: "inline-flex", flexWrap: "wrap", alignItems: "center", columnGap: 8, rowGap: 4 } satisfies CSSProperties,
  counts: { fontSize: 12, fontWeight: 500, letterSpacing: 0, color: "var(--text-muted)" } satisfies CSSProperties,
  mark: { padding: "1px 7px", fontSize: 11 } satisfies CSSProperties,
} as const;
