import type { CSSProperties } from "react";

/** Co-located styles for DocumentList. */
export const s = {
  list: { margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 2 } satisfies CSSProperties,
  item: (current: boolean): CSSProperties => ({
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    gap: 3,
    width: "100%",
    padding: "8px 10px",
    border: "none",
    borderRadius: 6,
    textAlign: "left",
    cursor: "pointer",
    color: "var(--text-primary)",
    background: current ? "var(--bg-elevated)" : "transparent",
  }),
  name: { fontSize: 13, fontWeight: 600, overflowWrap: "anywhere" } satisfies CSSProperties,
  folder: { fontSize: 12, color: "var(--text-muted)", overflowWrap: "anywhere" } satisfies CSSProperties,
  marks: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 } satisfies CSSProperties,
  mark: { fontSize: 12, color: "var(--warn)" } satisfies CSSProperties,
} as const;
