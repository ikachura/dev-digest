import type { CSSProperties } from "react";

export const s = {
  card: {
    flex: "1 1 200px",
    minWidth: 0,
    padding: 16,
    borderRadius: 9,
    border: "1px solid var(--border)",
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  label: { fontSize: 12, fontWeight: 600, color: "var(--text-muted)" } satisfies CSSProperties,
  value: {
    marginTop: 10,
    fontSize: 24,
    fontWeight: 700,
    letterSpacing: "-0.02em",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  details: { marginTop: 10 } satisfies CSSProperties,
} as const;
