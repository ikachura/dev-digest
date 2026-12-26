import type { CSSProperties } from "react";

export const s = {
  card: {
    borderRadius: 8,
    border: "1px solid var(--border)",
    background: "var(--bg-elevated)",
    overflow: "hidden",
  } satisfies CSSProperties,
  header: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "4px 10px",
    padding: "12px 14px",
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  icon: { color: "var(--text-muted)", flexShrink: 0 } satisfies CSSProperties,
  place: { fontSize: 13, overflowWrap: "anywhere" } satisfies CSSProperties,
  title: { fontSize: 14, fontWeight: 600, overflowWrap: "anywhere" } satisfies CSSProperties,
  /** The 1px gaps show the background: lines between the takes, also after a wrap. */
  takes: {
    display: "flex",
    flexWrap: "wrap",
    gap: 1,
    margin: 0,
    padding: 0,
    listStyle: "none",
    background: "var(--border)",
  } satisfies CSSProperties,
  take: {
    flex: "1 1 220px",
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    gap: 6,
    padding: "12px 14px",
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  finding: {
    fontSize: 13,
    lineHeight: 1.4,
    color: "var(--text-secondary)",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  dismissed: { marginLeft: 8, fontSize: 12, fontWeight: 600, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
