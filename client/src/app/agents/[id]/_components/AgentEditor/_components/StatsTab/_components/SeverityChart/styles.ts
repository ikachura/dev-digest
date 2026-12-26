import type { CSSProperties } from "react";
import { CHART_HEIGHT } from "./constants";

export const s = {
  root: { position: "relative" } satisfies CSSProperties,
  bars: { display: "flex", alignItems: "flex-end", gap: 6, height: CHART_HEIGHT } satisfies CSSProperties,
  bar: {
    flex: 1,
    minWidth: 0,
    height: "100%",
    display: "flex",
    flexDirection: "column",
    justifyContent: "flex-end",
    gap: 1,
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  segment: (share: number, color: string): CSSProperties => ({
    height: `${share * 100}%`,
    minHeight: 2,
    borderRadius: 2,
    background: color,
  }),
  legend: {
    display: "flex",
    flexWrap: "wrap",
    gap: 14,
    margin: "12px 0 0",
    padding: 0,
    listStyle: "none",
    fontSize: 11.5,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  legendItem: { display: "inline-flex", alignItems: "center", gap: 5 } satisfies CSSProperties,
  swatch: (color: string): CSSProperties => ({ width: 9, height: 9, borderRadius: 2, background: color }),
  // On a wrapper: a table ignores a 1px width.
  srOnly: {
    position: "absolute",
    width: 1,
    height: 1,
    margin: -1,
    overflow: "hidden",
    clipPath: "inset(50%)",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  note: { margin: 0, fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
