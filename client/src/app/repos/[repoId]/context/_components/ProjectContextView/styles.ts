import type { CSSProperties } from "react";

/** Co-located styles for ProjectContextView (two-column page layout). */
export const s = {
  page: { display: "flex", height: "calc(100vh - 52px)" } satisfies CSSProperties,
  side: {
    width: 300,
    flexShrink: 0,
    display: "flex",
    flexDirection: "column",
    minHeight: 0,
    borderRight: "1px solid var(--border)",
  } satisfies CSSProperties,
  scroll: { flex: 1, minHeight: 0, overflow: "auto", padding: 8 } satisfies CSSProperties,
  note: { margin: "10px 8px", fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
  version: { padding: "10px 12px", borderTop: "1px solid var(--border)" } satisfies CSSProperties,
  main: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", overflow: "auto" } satisfies CSSProperties,
  loading: { padding: 28, display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
} as const;
