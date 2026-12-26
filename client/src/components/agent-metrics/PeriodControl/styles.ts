import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8 } satisfies CSSProperties,
  buttons: {
    display: "flex",
    gap: 2,
    padding: 2,
    border: "1px solid var(--border)",
    borderRadius: 8,
  } satisfies CSSProperties,
  form: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 } satisfies CSSProperties,
  field: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    fontSize: 12.5,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  input: {
    padding: "4px 8px",
    fontSize: 12.5,
    borderRadius: 6,
    border: "1px solid var(--border-strong)",
    background: "var(--bg-elevated)",
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  problem: { fontSize: 12.5, color: "var(--crit)" } satisfies CSSProperties,
} as const;
