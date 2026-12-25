import type { CSSProperties } from "react";

/** Co-located styles for TourSections. */
export const s = {
  card: { border: "1px solid var(--border)", borderRadius: 10, background: "var(--bg-surface)", padding: "14px 16px 16px", scrollMarginTop: 8 } satisfies CSSProperties,
  cardHeader: { display: "flex", alignItems: "center", gap: 10, marginBottom: 12 } satisfies CSSProperties,
  cardIcon: { width: 26, height: 26, borderRadius: 6, display: "grid", placeItems: "center", background: "var(--accent-bg)", color: "var(--accent-text)" } satisfies CSSProperties,
  cardTitle: { margin: 0, flex: 1, fontSize: 15, fontWeight: 600 } satisfies CSSProperties,
  text: { margin: "0 0 12px", fontSize: 14, lineHeight: 1.6, color: "var(--text-secondary)", whiteSpace: "pre-line", overflowWrap: "anywhere" } satisfies CSSProperties,
  code: { padding: "1px 5px", borderRadius: 4, fontSize: "0.92em", background: "var(--bg-elevated)", color: "var(--accent-text)" } satisfies CSSProperties,
  facts: { display: "grid", gridTemplateColumns: "150px 1fr", gap: "8px 12px", margin: 0, fontSize: 13.5, lineHeight: 1.5 } satisfies CSSProperties,
  factName: { color: "var(--text-muted)" } satisfies CSSProperties,
  factValue: { margin: 0, color: "var(--text-secondary)", overflowWrap: "anywhere" } satisfies CSSProperties,
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  row: { display: "flex", alignItems: "center", gap: 12, padding: "9px 12px", borderRadius: 7, border: "1px solid var(--border)", background: "var(--bg-primary)" } satisfies CSSProperties,
  rowMain: { flex: 1, minWidth: 0 } satisfies CSSProperties,
  path: { fontSize: 13, color: "var(--text-primary)", overflowWrap: "anywhere" } satisfies CSSProperties,
  note: { marginTop: 3, fontSize: 13, lineHeight: 1.5, color: "var(--text-secondary)", overflowWrap: "anywhere" } satisfies CSSProperties,
  number: { flex: "0 0 20px", height: 20, borderRadius: 99, display: "grid", placeItems: "center", fontSize: 11, background: "var(--accent-bg)", color: "var(--accent-text)" } satisfies CSSProperties,
  open: { padding: "4px 10px", borderRadius: 6, border: "1px solid var(--border-strong)", fontSize: 12.5, color: "var(--text-primary)", textDecoration: "none" } satisfies CSSProperties,
  empty: { margin: 0, fontSize: 13.5, color: "var(--text-muted)" } satisfies CSSProperties,
};
