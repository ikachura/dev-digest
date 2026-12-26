import type { CSSProperties } from "react";

export const s = {
  wrap: { maxWidth: 960 } satisfies CSSProperties,
  header: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, marginBottom: 16 } satisfies CSSProperties,
  h2: { fontSize: 18, fontWeight: 700 } satisfies CSSProperties,
  spacer: { flex: 1 } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 10, marginBottom: 24 } satisfies CSSProperties,
  addRepo: { borderStyle: "dashed", padding: "14px" } satisfies CSSProperties,
} as const;
