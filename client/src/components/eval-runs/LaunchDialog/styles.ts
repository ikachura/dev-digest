import type { CSSProperties } from "react";

export const s = {
  body: { display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
  fieldset: { margin: 0, padding: 0, border: 0, minWidth: 0 } satisfies CSSProperties,
  legend: { padding: 0, fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  options: { display: "flex", gap: 18, margin: "8px 0" } satisfies CSSProperties,
  option: { display: "flex", alignItems: "center", gap: 6, cursor: "pointer" } satisfies CSSProperties,
  totals: { margin: 0, display: "flex", flexDirection: "column", gap: 6 } satisfies CSSProperties,
  row: { display: "flex", justifyContent: "space-between", gap: 16 } satisfies CSSProperties,
  value: {
    margin: 0,
    minWidth: 0,
    textAlign: "right",
    fontWeight: 600,
    color: "var(--text-primary)",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
} as const;
