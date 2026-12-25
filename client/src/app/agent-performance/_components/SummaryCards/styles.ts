import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", flexDirection: "column", gap: 10, marginBottom: 22 } satisfies CSSProperties,
  name: { fontSize: 16 } satisfies CSSProperties,
  activeDetails: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    gap: 4,
    fontSize: 13,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
} as const;
