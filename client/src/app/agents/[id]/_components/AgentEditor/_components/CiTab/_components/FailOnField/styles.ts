import type { CSSProperties } from "react";

export const s = {
  wrap: { maxWidth: 420, marginBottom: 24 } satisfies CSSProperties,
  label: { display: "block", fontSize: 13, fontWeight: 600, color: "var(--text-secondary)" } satisfies CSSProperties,
  name: { display: "block", marginBottom: 8 } satisfies CSSProperties,
  hint: { fontSize: 12, color: "var(--text-muted)", marginTop: 8, lineHeight: 1.45 } satisfies CSSProperties,
  saved: { fontSize: 13, color: "var(--ok)", marginTop: 8 } satisfies CSSProperties,
  error: { fontSize: 13, color: "var(--crit)", marginTop: 8 } satisfies CSSProperties,
} as const;
