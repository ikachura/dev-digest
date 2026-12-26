import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  limit: { fontSize: 12.5, color: "var(--warn)" } satisfies CSSProperties,
  error: { fontSize: 12.5, color: "var(--crit)", overflowWrap: "anywhere" } satisfies CSSProperties,
};
