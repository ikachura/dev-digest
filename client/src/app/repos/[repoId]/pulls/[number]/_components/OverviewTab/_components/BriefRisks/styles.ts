import type { CSSProperties } from "react";
import type { RiskSeverity } from "@devdigest/shared";

/** Colour per severity; the badge always has the word too. */
export const SEVERITY_TONES: Record<RiskSeverity, { color: string; bg: string }> = {
  high: { color: "var(--crit)", bg: "var(--crit-bg)" },
  medium: { color: "var(--warn)", bg: "var(--warn-bg)" },
  low: { color: "var(--info)", bg: "var(--info-bg)" },
};

/** Left edge of the title: files and the explanation stand under it. */
const TEXT_INDENT = 35;

export const s = {
  empty: { margin: 0, fontSize: 13.5, lineHeight: 1.5, color: "var(--text-muted)" } satisfies CSSProperties,
  list: {
    display: "flex",
    flexDirection: "column",
    gap: 10,
    margin: 0,
    padding: 0,
    listStyle: "none",
  } satisfies CSSProperties,
  item: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-surface)",
    paddingBottom: 10,
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  toggle: {
    display: "flex",
    alignItems: "flex-start",
    gap: 8,
    width: "100%",
    padding: "10px 12px 6px",
    border: 0,
    borderRadius: 8,
    background: "transparent",
    color: "var(--text-primary)",
    textAlign: "left",
    cursor: "pointer",
  } satisfies CSSProperties,
  icon: (color: string): CSSProperties => ({ color, flexShrink: 0, marginTop: 2 }),
  main: { flex: 1, minWidth: 0 } satisfies CSSProperties,
  title: { display: "block", fontSize: 13.5, fontWeight: 600, lineHeight: 1.45 } satisfies CSSProperties,
  meta: { display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 } satisfies CSSProperties,
  files: { margin: 0, padding: `0 12px 0 ${TEXT_INDENT}px`, listStyle: "none" } satisfies CSSProperties,
  explanation: {
    margin: "8px 0 0",
    padding: `0 12px 0 ${TEXT_INDENT}px`,
    fontSize: 13,
    lineHeight: 1.55,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
} as const;
