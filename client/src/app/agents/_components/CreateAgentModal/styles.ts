import type { CSSProperties } from "react";

/** Co-located styles for CreateAgentModal. */
export const s = {
  footer: { display: "flex", gap: 10, justifyContent: "flex-end", alignItems: "center" } satisfies CSSProperties,
  missing: { marginRight: "auto", fontSize: 12.5, color: "var(--warn)" } satisfies CSSProperties,
  error: { marginTop: 4, fontSize: 13, color: "var(--crit)" } satisfies CSSProperties,
  body: { padding: 24 } satisfies CSSProperties,
} as const;
