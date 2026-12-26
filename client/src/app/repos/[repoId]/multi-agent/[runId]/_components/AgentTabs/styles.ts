import type { CSSProperties } from "react";

export const s = {
  tabs: { overflowX: "auto", whiteSpace: "nowrap" } satisfies CSSProperties,
  panel: {
    display: "flex",
    flexDirection: "column",
    gap: 12,
    maxWidth: 760,
    marginTop: 20,
  } satisfies CSSProperties,
  summary: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 16,
    padding: "16px 18px",
    borderRadius: 8,
    border: "1px solid var(--border)",
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  summaryMain: { flex: "1 1 260px", minWidth: 0 } satisfies CSSProperties,
  nameRow: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 } satisfies CSSProperties,
  summaryText: {
    marginTop: 6,
    fontSize: 14,
    lineHeight: 1.5,
    color: "var(--text-secondary)",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  summarySide: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-end",
    gap: 6,
  } satisfies CSSProperties,
} as const;
