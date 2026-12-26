import type { CSSProperties } from "react";

export const s = {
  note: { margin: 0, fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
