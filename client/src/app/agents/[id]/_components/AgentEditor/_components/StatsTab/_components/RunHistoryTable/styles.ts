import type { CSSProperties } from "react";

export const s = {
  frame: {
    overflowX: "auto",
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  table: { width: "100%", borderCollapse: "collapse", fontSize: 12.5 } satisfies CSSProperties,
  head: {
    padding: "9px 12px",
    textAlign: "left",
    fontSize: 10.5,
    fontWeight: 700,
    letterSpacing: "0.04em",
    textTransform: "uppercase",
    whiteSpace: "nowrap",
    color: "var(--text-muted)",
    background: "var(--bg-surface)",
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  cell: { padding: "8px 12px", whiteSpace: "nowrap", borderTop: "1px solid var(--border)" } satisfies CSSProperties,
  more: { marginTop: 12 } satisfies CSSProperties,
} as const;
