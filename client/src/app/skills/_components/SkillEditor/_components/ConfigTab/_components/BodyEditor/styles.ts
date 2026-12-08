import type { CSSProperties } from "react";

const LINE_HEIGHT = 20;
const PAD_Y = 10;

/** Co-located styles for BodyEditor (code-editor look; gutter and text share a line height). */
export const s = {
  frame: {
    border: "1px solid var(--border-strong)",
    borderRadius: 8,
    overflow: "hidden",
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  header: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "7px 12px",
    borderBottom: "1px solid var(--border)",
    background: "var(--bg-surface)",
    fontSize: 12.5,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  tokens: { marginLeft: "auto", fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  scroller: { display: "flex", maxHeight: 520, overflow: "auto" } satisfies CSSProperties,
  gutter: {
    flexShrink: 0,
    padding: `${PAD_Y}px 10px ${PAD_Y}px 12px`,
    textAlign: "right",
    fontSize: 12.5,
    lineHeight: `${LINE_HEIGHT}px`,
    color: "var(--text-muted)",
    background: "var(--bg-surface)",
    borderRight: "1px solid var(--border)",
    userSelect: "none",
    whiteSpace: "pre",
  } satisfies CSSProperties,
  textarea: (lines: number): CSSProperties => ({
    flex: 1,
    minWidth: 0,
    height: lines * LINE_HEIGHT + PAD_Y * 2,
    minHeight: 12 * LINE_HEIGHT + PAD_Y * 2,
    padding: `${PAD_Y}px 12px`,
    border: "none",
    outline: "none",
    resize: "none",
    overflow: "hidden",
    whiteSpace: "pre",
    fontSize: 12.5,
    lineHeight: `${LINE_HEIGHT}px`,
    background: "transparent",
    color: "var(--text-primary)",
  }),
} as const;
