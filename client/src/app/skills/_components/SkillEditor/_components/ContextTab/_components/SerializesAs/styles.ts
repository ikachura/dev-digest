import type { CSSProperties } from "react";

/** Co-located styles for SerializesAs. */
export const s = {
  wrap: { marginTop: 18 } satisfies CSSProperties,
  title: {
    margin: "0 0 8px",
    fontSize: 12,
    fontWeight: 700,
    letterSpacing: 0.6,
    textTransform: "uppercase",
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  pre: {
    margin: 0,
    padding: "12px 14px",
    fontSize: 12.5,
    lineHeight: 1.55,
    borderRadius: 8,
    border: "1px solid var(--border)",
    background: "var(--code-bg)",
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  note: { margin: "6px 0 0", fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
