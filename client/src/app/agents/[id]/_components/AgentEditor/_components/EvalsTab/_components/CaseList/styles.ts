import type { CSSProperties } from "react";

export const s = {
  list: {
    margin: 0,
    padding: 0,
    listStyle: "none",
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  row: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 12,
    padding: "10px 14px",
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  main: { flex: "1 1 260px", minWidth: 0 } satisfies CSSProperties,
  /** One line; the full text is in `title`. */
  name: {
    display: "block",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontSize: 13,
    fontWeight: 600,
  } satisfies CSSProperties,
  details: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 10,
    marginTop: 4,
    fontSize: 12,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  state: { display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 } satisfies CSSProperties,
  changed: { fontSize: 11.5, color: "var(--warn)" } satisfies CSSProperties,
  buttons: { display: "flex", gap: 6 } satisfies CSSProperties,
} as const;
