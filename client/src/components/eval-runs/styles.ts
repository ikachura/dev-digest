import type { CSSProperties } from "react";

/** Styles used by several eval components. */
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
  note: { margin: 0, fontSize: 12, color: "var(--text-muted)", lineHeight: 1.5 } satisfies CSSProperties,
  sub: { whiteSpace: "normal", fontSize: 11.5, fontWeight: 500, letterSpacing: 0, color: "var(--text-muted)" } satisfies CSSProperties,
  /** Tables scroll sideways inside it; positioned, because the cells hold `srOnly` texts. */
  frame: {
    position: "relative",
    overflowX: "auto",
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  table: { width: "100%", borderCollapse: "collapse", fontSize: 12.5 } satisfies CSSProperties,
  head: {
    padding: "9px 12px",
    textAlign: "left",
    fontSize: 11.5,
    fontWeight: 700,
    whiteSpace: "nowrap",
    color: "var(--text-muted)",
    background: "var(--bg-surface)",
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  cell: {
    padding: "8px 12px",
    textAlign: "left",
    fontWeight: 400,
    verticalAlign: "top",
    whiteSpace: "nowrap",
    borderTop: "1px solid var(--border)",
  } satisfies CSSProperties,
  /** One line; the full text goes into `title`. */
  cut: { display: "block", maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis" } satisfies CSSProperties,
  wrap: { minWidth: 160, whiteSpace: "normal", overflowWrap: "anywhere" } satisfies CSSProperties,
  heading: { margin: "0 0 10px", fontSize: 14, fontWeight: 700 } satisfies CSSProperties,
  pre: {
    margin: "6px 0 0",
    maxHeight: 360,
    overflow: "auto",
    padding: "8px 12px",
    fontSize: 12,
    lineHeight: 1.55,
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-primary)",
  } satisfies CSSProperties,
  stack: { display: "flex", flexDirection: "column", gap: 24 } satisfies CSSProperties,
} as const;
