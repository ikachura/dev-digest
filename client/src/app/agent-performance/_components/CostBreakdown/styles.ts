import type { CSSProperties } from "react";

export const s = {
  row: { display: "flex", flexWrap: "wrap", gap: 16 } satisfies CSSProperties,
  card: { flex: "1 1 380px", minWidth: 0 } satisfies CSSProperties,
  title: { marginBottom: 14, fontSize: 12, fontWeight: 600, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
