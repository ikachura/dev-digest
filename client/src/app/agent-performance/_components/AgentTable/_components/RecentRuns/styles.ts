import type { CSSProperties } from "react";

export const s = {
  title: { marginBottom: 6, fontSize: 11.5, color: "var(--text-muted)" } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 6, margin: 0, padding: 0, listStyle: "none" } satisfies CSSProperties,
  item: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 16, fontSize: 12.5 } satisfies CSSProperties,
  when: { minWidth: 170, color: "var(--text-secondary)" } satisfies CSSProperties,
} as const;
