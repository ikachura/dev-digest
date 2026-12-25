import type { CSSProperties } from "react";

export const s = {
  list: { margin: 0, padding: 0, listStyle: "none" } satisfies CSSProperties,
  note: { margin: 0, fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
  coverage: { marginTop: 10 } satisfies CSSProperties,
} as const;
