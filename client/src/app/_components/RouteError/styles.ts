import type { CSSProperties } from "react";

/** Co-located styles for RouteError. */
export const s = {
  digest: {
    marginTop: 8,
    fontSize: 12,
    fontFamily: "var(--font-mono, monospace)",
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  actions: { marginTop: 16 } satisfies CSSProperties,
} as const;
