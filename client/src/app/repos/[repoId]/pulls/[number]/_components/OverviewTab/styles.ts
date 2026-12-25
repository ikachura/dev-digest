import type { CSSProperties } from "react";

export const s = {
  stack: { display: "flex", flexDirection: "column", gap: 24 } satisfies CSSProperties,
  /** Two cards side by side; one column when a card would get narrower than 420px. */
  cards: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(min(420px, 100%), 1fr))",
    gap: 24,
    alignItems: "start",
  } satisfies CSSProperties,
  /** Lets long paths truncate instead of widening the column. */
  cell: { minWidth: 0 } satisfies CSSProperties,
  /** The intent and, under it, the risks of the brief. */
  column: { display: "flex", flexDirection: "column", gap: 24, minWidth: 0 } satisfies CSSProperties,
  /** Link from the brief to a file of the diff; a long path wraps. */
  fileLink: {
    fontSize: 12.5,
    lineHeight: 1.5,
    color: "var(--accent-text)",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  descriptionBox: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
    padding: 18,
    fontSize: 14,
    color: "var(--text-secondary)",
    whiteSpace: "pre-wrap",
    lineHeight: 1.55,
  } satisfies CSSProperties,
} as const;
