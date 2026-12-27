import type { CSSProperties } from "react";

export const s = {
  frame: {
    position: "relative",
    overflowX: "auto",
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  table: { width: "100%", borderCollapse: "collapse", fontSize: 12.5 } satisfies CSSProperties,
  head: {
    padding: "9px 12px",
    textAlign: "left",
    fontSize: 11.5,
    fontWeight: 700,
    whiteSpace: "nowrap",
    color: "var(--text-muted)",
    background: "var(--bg-surface)",
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  cell: {
    padding: "10px 12px",
    textAlign: "left",
    fontWeight: 400,
    verticalAlign: "top",
    whiteSpace: "nowrap",
    borderTop: "1px solid var(--border)",
  } satisfies CSSProperties,
  name: { display: "flex", alignItems: "center", gap: 6, fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  cut: { display: "block", maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis" } satisfies CSSProperties,
  noValues: { marginTop: 4, color: "var(--text-secondary)" } satisfies CSSProperties,
  latest: { display: "flex", alignItems: "flex-start", gap: 6, marginTop: 6, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
