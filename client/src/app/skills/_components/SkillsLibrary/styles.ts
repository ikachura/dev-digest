import type { CSSProperties } from "react";

/** Co-located styles for SkillsLibrary (two-column page layout). */
export const s = {
  page: { display: "flex", height: "calc(100vh - 52px)" } satisfies CSSProperties,
  right: { flex: 1, display: "flex", flexDirection: "column", minWidth: 0, minHeight: 0 } satisfies CSSProperties,
  loading: { flex: 1, padding: 28, display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
  emptyActions: { display: "flex", justifyContent: "center", gap: 10, marginTop: -40 } satisfies CSSProperties,
} as const;
