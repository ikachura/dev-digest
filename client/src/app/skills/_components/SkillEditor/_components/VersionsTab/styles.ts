import type { CSSProperties } from "react";

/** Co-located styles for VersionsTab. */
export const s = {
  wrap: { maxWidth: 820 } satisfies CSSProperties,
  h2: { fontSize: 18, fontWeight: 700 } satisfies CSSProperties,
  hint: { fontSize: 13, color: "var(--text-secondary)", margin: "4px 0 16px" } satisfies CSSProperties,
  list: { listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  row: {
    display: "flex",
    flexWrap: "wrap",
    rowGap: 8,
    alignItems: "center",
    gap: 14,
    padding: "10px 14px",
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  version: { fontSize: 13, fontWeight: 700, minWidth: 44 } satisfies CSSProperties,
  date: { fontSize: 13, color: "var(--text-secondary)", minWidth: 170, fontVariantNumeric: "tabular-nums" } satisfies CSSProperties,
  current: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    fontSize: 12.5,
    fontWeight: 600,
    color: "var(--ok)",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  restored: {
    fontSize: 11.5,
    color: "var(--text-secondary)",
    border: "1px solid var(--border)",
    borderRadius: 999,
    padding: "1px 8px",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  dot: { width: 7, height: 7, borderRadius: "50%", background: "var(--ok)" } satisfies CSSProperties,
  actions: { marginLeft: "auto", display: "flex", gap: 8, flexShrink: 0 } satisfies CSSProperties,
} as const;
