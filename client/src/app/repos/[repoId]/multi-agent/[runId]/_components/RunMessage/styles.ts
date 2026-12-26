import type { CSSProperties } from "react";

export const s = {
  error: {
    fontSize: 13,
    lineHeight: 1.5,
    color: "var(--crit)",
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
} as const;
