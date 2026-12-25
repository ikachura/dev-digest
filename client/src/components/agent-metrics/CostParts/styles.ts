import type { CSSProperties } from "react";

export const s = {
  list: { display: "flex", flexDirection: "column", gap: 4, margin: 0, fontSize: 12.5 } satisfies CSSProperties,
  row: {
    display: "flex",
    justifyContent: "space-between",
    gap: 10,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  value: { margin: 0, fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  explanation: { margin: "8px 0 0" } satisfies CSSProperties,
} as const;
