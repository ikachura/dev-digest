import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  total: { marginBottom: 8, fontSize: 13, fontWeight: 600 } satisfies CSSProperties,
} as const;
