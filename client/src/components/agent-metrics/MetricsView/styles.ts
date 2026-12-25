import type { CSSProperties } from "react";

export const s = {
  loading: { position: "relative", display: "flex", flexDirection: "column", gap: 22 } satisfies CSSProperties,
  cards: { display: "flex", flexWrap: "wrap", gap: 14 } satisfies CSSProperties,
  card: { flex: "1 1 200px", width: "auto" } satisfies CSSProperties,
  notice: {
    marginBottom: 14,
    padding: "10px 14px",
    fontSize: 13,
    borderRadius: 8,
    border: "1px solid var(--warn)",
    background: "var(--warn-bg)",
    color: "var(--text-primary)",
  } satisfies CSSProperties,
} as const;
