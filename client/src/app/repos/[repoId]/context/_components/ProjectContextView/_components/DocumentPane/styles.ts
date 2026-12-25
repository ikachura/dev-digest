import type { CSSProperties } from "react";

/** Co-located styles for DocumentPane. */
export const s = {
  header: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    padding: "14px 28px",
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  h1: { fontSize: 14, fontWeight: 700, overflowWrap: "anywhere" } satisfies CSSProperties,
  usedBy: { fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
  body: { padding: 28, maxWidth: 820 } satisfies CSSProperties,
} as const;
