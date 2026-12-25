import type { CSSProperties } from "react";

/** Co-located styles for LimitWarning. */
export const s = {
  box: {
    marginTop: 14,
    padding: "10px 14px",
    borderRadius: 8,
    border: "1px solid var(--warn)",
    background: "var(--warn-bg)",
    fontSize: 13,
  } satisfies CSSProperties,
  title: { display: "flex", alignItems: "center", gap: 8, fontWeight: 600, color: "var(--warn)" } satisfies CSSProperties,
  line: { margin: "6px 0 0", color: "var(--text-secondary)", overflowWrap: "anywhere" } satisfies CSSProperties,
} as const;
