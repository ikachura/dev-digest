import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", alignItems: "center", gap: 20 } satisfies CSSProperties,
  ring: { flexShrink: 0 } satisfies CSSProperties,
  list: {
    flex: 1,
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    gap: 8,
    margin: 0,
    padding: 0,
    listStyle: "none",
  } satisfies CSSProperties,
  item: { display: "flex", alignItems: "center", gap: 10, fontSize: 13 } satisfies CSSProperties,
  swatch: (color: string): CSSProperties => ({
    width: 9,
    height: 9,
    flexShrink: 0,
    borderRadius: 2,
    background: color,
  }),
  label: { flex: 1, minWidth: 0, overflowWrap: "anywhere", color: "var(--text-secondary)" } satisfies CSSProperties,
  value: { fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
} as const;
