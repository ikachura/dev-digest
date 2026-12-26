import type { CSSProperties } from "react";

export const s = {
  root: {
    display: "flex",
    flexDirection: "column",
    gap: 12,
    paddingBottom: 16,
    marginBottom: 20,
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 } satisfies CSSProperties,
  h1: { fontSize: 20, fontWeight: 700, letterSpacing: "-0.02em" } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  views: {
    marginLeft: "auto",
    display: "flex",
    gap: 2,
    padding: 2,
    borderRadius: 8,
    border: "1px solid var(--border)",
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  pr: {
    flex: "1 1 260px",
    minWidth: 0,
    fontSize: 14,
    fontWeight: 600,
    color: "var(--text-primary)",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  totals: { fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  totalsIcon: {
    display: "inline-block",
    verticalAlign: "-2px",
    marginRight: 6,
    color: "var(--accent)",
  } satisfies CSSProperties,
  notes: {
    display: "flex",
    flexWrap: "wrap",
    gap: "4px 14px",
    fontSize: 12,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  changed: { color: "var(--warn)", fontWeight: 600 } satisfies CSSProperties,
  intentCost: { marginLeft: "auto" } satisfies CSSProperties,
} as const;
