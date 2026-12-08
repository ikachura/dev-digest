import type { CSSProperties } from "react";

/** Co-located styles for ImportPreview. */
export const s = {
  sourceRow: { display: "flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
  source: {
    flex: 1,
    minWidth: 0,
    fontSize: 13,
    color: "var(--text-muted)",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  trust: {
    display: "flex",
    gap: 10,
    alignItems: "flex-start",
    padding: "10px 12px",
    borderRadius: 8,
    border: "1px solid var(--warn)",
    background: "var(--warn-bg)",
    fontSize: 13,
    lineHeight: 1.45,
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  trustIcon: { color: "var(--warn)", flexShrink: 0, marginTop: 2 } satisfies CSSProperties,
  sectionTitle: { fontSize: 13, fontWeight: 600, color: "var(--text-secondary)", marginBottom: 8 } satisfies CSSProperties,
  list: { margin: 0, paddingLeft: 18, fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.6 } satisfies CSSProperties,
  section: { marginBottom: 20 } satisfies CSSProperties,
  /** No own scroll: the modal body scrolls, so there is never a scroll inside a scroll. */
  bodyBox: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    padding: "14px 18px",
    background: "var(--bg-surface)",
    fontSize: 13.5,
  } satisfies CSSProperties,
} as const;
