import type { CSSProperties } from "react";

/** Styles used by several parts of the results page. */
export const shared = {
  /** For screen readers only; the parent must be positioned. */
  srOnly: {
    position: "absolute",
    width: 1,
    height: 1,
    margin: -1,
    padding: 0,
    border: 0,
    overflow: "hidden",
    clipPath: "inset(50%)",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  note: { fontSize: 13, lineHeight: 1.5, color: "var(--text-muted)" } satisfies CSSProperties,
  numbers: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  agentName: { fontSize: 14, fontWeight: 600, overflowWrap: "anywhere" } satisfies CSSProperties,
  traceButton: {
    padding: 0,
    border: "none",
    background: "none",
    fontSize: 12.5,
    color: "var(--text-secondary)",
    cursor: "pointer",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
} as const;
