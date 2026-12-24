import type { CSSProperties } from "react";
import type { GraphNodeKind } from "./layout";

/** Border, fill and text per node kind; the legend swatches reuse them. */
export const NODE_TONES: Record<GraphNodeKind, { stroke: string; fill: string; text: string }> = {
  symbol: { stroke: "var(--accent)", fill: "var(--bg-elevated)", text: "var(--text-primary)" },
  caller: { stroke: "var(--border-strong)", fill: "var(--bg-elevated)", text: "var(--text-primary)" },
  endpoint: { stroke: "var(--accent)", fill: "var(--accent-bg)", text: "var(--accent-text)" },
  cron: { stroke: "var(--warn)", fill: "var(--warn-bg)", text: "var(--warn)" },
};

export const g = {
  stack: { display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  select: { display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  /** Wider than the card → scrolls here; `margin: auto` centres a narrow graph
      without cutting its left side when it overflows. */
  scroll: { display: "flex", overflowX: "auto", padding: "8px 0" } satisfies CSSProperties,
  svg: { display: "block", flexShrink: 0, margin: "0 auto" } satisfies CSSProperties,
  text: { fontSize: 11.5 } satisfies CSSProperties,
  legend: {
    display: "flex",
    flexWrap: "wrap",
    gap: "4px 16px",
    margin: 0,
    padding: 0,
    listStyle: "none",
    fontSize: 12,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  legendItem: { display: "inline-flex", alignItems: "center", gap: 6 } satisfies CSSProperties,
  swatch: (kind: GraphNodeKind): CSSProperties => ({
    width: 12,
    height: 9,
    borderRadius: 3,
    border: `1px solid ${NODE_TONES[kind].stroke}`,
    background: NODE_TONES[kind].fill,
  }),
};
