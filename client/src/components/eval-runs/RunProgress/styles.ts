import type { CSSProperties } from "react";

export const s = {
  root: { position: "relative" } satisfies CSSProperties,
  box: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 12,
    padding: "10px 14px",
    fontSize: 13,
    borderRadius: 8,
    border: "1px solid var(--border)",
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  label: { fontWeight: 600 } satisfies CSSProperties,
  count: { color: "var(--text-secondary)" } satisfies CSSProperties,
  failed: { color: "var(--crit)" } satisfies CSSProperties,
  bar: { flex: "1 1 120px" } satisfies CSSProperties,
} as const;
