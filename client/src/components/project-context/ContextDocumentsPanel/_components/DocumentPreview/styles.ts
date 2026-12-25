import type { CSSProperties } from "react";

/** Co-located styles for DocumentPreview. */
export const s = {
  body: { padding: "18px 24px" } satisfies CSSProperties,
  loading: { display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
} as const;
