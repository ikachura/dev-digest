import type { CSSProperties } from "react";

/** Co-located styles for ContextVersionBar. */
export const s = {
  bar: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8, fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
  sha: { color: "var(--text-secondary)" } satisfies CSSProperties,
} as const;
