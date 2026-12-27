import type { CSSProperties } from "react";

const TOOLTIP_WIDTH = 270;
const GAP = 14;

export const s = {
  card: {
    padding: 16,
    borderRadius: 9,
    border: "1px solid var(--border)",
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  legend: {
    display: "flex",
    flexWrap: "wrap",
    gap: 18,
    margin: "0 0 10px",
    padding: 0,
    listStyle: "none",
    fontSize: 12.5,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  legendItem: { display: "flex", alignItems: "center", gap: 8 } satisfies CSSProperties,
  /** `minWidth: 0` and the clipped width let the card become narrower than the last drawing. */
  plot: { position: "relative", width: "100%", minWidth: 0 } satisfies CSSProperties,
  svg: { display: "block", maxWidth: "100%" } satisfies CSSProperties,
  grid: { stroke: "var(--border)", strokeWidth: 1 } satisfies CSSProperties,
  axis: { fontSize: 11, fill: "var(--text-secondary)" } satisfies CSSProperties,
  line: ({ color, dash }: { color: string; dash?: string }): CSSProperties => ({
    fill: "none",
    stroke: color,
    strokeWidth: 2,
    strokeDasharray: dash,
    strokeLinejoin: "round",
  }),
  breakLine: { stroke: "var(--warn)", strokeWidth: 1.5, strokeDasharray: "4 4" } satisfies CSSProperties,
  breakMark: { fontSize: 12, fontWeight: 700, fill: "var(--warn)" } satisfies CSSProperties,
  column: { fill: "transparent" } satisfies CSSProperties,
  cursor: { stroke: "var(--border-strong)", strokeWidth: 1 } satisfies CSSProperties,
  breaks: {
    margin: "10px 0 0",
    padding: 0,
    listStyle: "none",
    fontSize: 12.5,
    lineHeight: 1.55,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  tooltip: (x: number, width: number): CSSProperties => ({
    position: "absolute",
    zIndex: 5,
    top: 8,
    // On the side of the point that has more room, and never outside the chart.
    left: Math.max(0, Math.min(width - TOOLTIP_WIDTH, x > width / 2 ? x - TOOLTIP_WIDTH - GAP : x + GAP)),
    width: TOOLTIP_WIDTH,
    maxWidth: "100%",
    padding: "10px 12px",
    fontSize: 12,
    borderRadius: 8,
    border: "1px solid var(--border-strong)",
    background: "var(--bg-surface)",
    boxShadow: "var(--shadow-modal)",
  }),
  tooltipTitle: { marginBottom: 6, fontWeight: 700 } satisfies CSSProperties,
  tooltipRow: {
    display: "flex",
    justifyContent: "space-between",
    gap: 12,
    lineHeight: 1.6,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  tooltipValue: {
    minWidth: 0,
    textAlign: "right",
    fontWeight: 600,
    color: "var(--text-primary)",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
} as const;
