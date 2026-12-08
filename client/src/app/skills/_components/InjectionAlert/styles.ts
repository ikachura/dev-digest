import type { CSSProperties } from "react";

/** Co-located styles for InjectionAlert. */
export const s = {
  box: {
    padding: "12px 14px",
    borderRadius: 8,
    border: "1px solid var(--crit)",
    background: "color-mix(in srgb, var(--crit) 10%, transparent)",
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  head: { display: "flex", alignItems: "center", gap: 8 } satisfies CSSProperties,
  icon: { color: "var(--crit)", flexShrink: 0 } satisfies CSSProperties,
  title: { fontSize: 13.5, fontWeight: 700 } satisfies CSSProperties,
  body: { margin: "6px 0 10px", fontSize: 13, lineHeight: 1.45, color: "var(--text-secondary)" } satisfies CSSProperties,
  list: { margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  item: { display: "flex", flexDirection: "column", gap: 3 } satisfies CSSProperties,
  rule: { fontSize: 12.5, fontWeight: 600, color: "var(--crit)" } satisfies CSSProperties,
  excerpt: {
    fontSize: 12,
    padding: "4px 8px",
    borderRadius: 5,
    background: "var(--bg-surface)",
    color: "var(--text-primary)",
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
  } satisfies CSSProperties,
} as const;
