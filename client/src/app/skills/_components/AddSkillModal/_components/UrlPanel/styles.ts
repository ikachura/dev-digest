import type { CSSProperties } from "react";

/** Co-located styles for UrlPanel. */
export const s = {
  wrap: { display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
  /** FormFields bring their own 20px bottom margin; the row of the button does not. */
  fields: { marginBottom: -4 } satisfies CSSProperties,
  actions: { display: "flex", gap: 10, alignItems: "center" } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  error: { fontSize: 13, color: "var(--crit)" } satisfies CSSProperties,
} as const;
