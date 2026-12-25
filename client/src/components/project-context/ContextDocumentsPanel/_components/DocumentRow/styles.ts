import type { CSSProperties } from "react";

/** Co-located styles for DocumentRow. */
export const s = {
  row: (attached: boolean, dragging: boolean): CSSProperties => ({
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 12,
    rowGap: 4,
    padding: "8px 14px",
    borderBottom: "1px solid var(--border)",
    background: dragging ? "var(--bg-hover)" : attached ? "var(--bg-elevated)" : "transparent",
    opacity: dragging ? 0.6 : 1,
  }),
  handle: (enabled: boolean): CSSProperties => ({
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: 20,
    height: 20,
    padding: 0,
    border: "none",
    borderRadius: 4,
    background: "none",
    color: "var(--text-muted)",
    cursor: enabled ? "grab" : "not-allowed",
    opacity: enabled ? 1 : 0.4,
    flexShrink: 0,
  }),
  handleSpacer: { width: 20, flexShrink: 0 } satisfies CSSProperties,
  label: { fontSize: 13, overflowWrap: "anywhere" } satisfies CSSProperties,
  name: { color: "var(--text-primary)" } satisfies CSSProperties,
  folder: { marginLeft: 4, fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  inherited: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 10 } satisfies CSSProperties,
  inheritedIcon: { width: 16, color: "var(--text-muted)", flexShrink: 0 } satisfies CSSProperties,
  mark: { display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12, color: "var(--warn)" } satisfies CSSProperties,
  end: { marginLeft: "auto", display: "flex", alignItems: "center", gap: 10, minHeight: 28 } satisfies CSSProperties,
} as const;
