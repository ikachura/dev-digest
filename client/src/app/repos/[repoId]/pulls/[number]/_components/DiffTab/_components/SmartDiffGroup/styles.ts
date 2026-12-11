import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  // Sticks right under the sticky PrDetailHeader (`--pr-header-h`, set by page.tsx);
  // opaque so the file cards scroll underneath it.
  header: {
    position: "sticky",
    top: "var(--pr-header-h, 0px)",
    zIndex: 2,
    display: "flex",
    alignItems: "center",
    gap: 8,
    margin: 0,
    background: "var(--bg-primary)",
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  toggle: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    flex: 1,
    minWidth: 0,
    padding: "8px 2px",
    background: "transparent",
    border: 0,
    color: "inherit",
    font: "inherit",
    textAlign: "left",
    cursor: "pointer",
  } satisfies CSSProperties,
  swatch: { width: 10, height: 10, borderRadius: 2, flexShrink: 0 } satisfies CSSProperties,
  label: { fontSize: 13.5, fontWeight: 700, color: "var(--text-primary)" } satisfies CSSProperties,
  subtitle: {
    fontSize: 12.5,
    fontWeight: 400,
    color: "var(--text-muted)",
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  right: { marginLeft: "auto", display: "flex", alignItems: "center", gap: 12, flexShrink: 0 } satisfies CSSProperties,
  findings: { fontSize: 12.5, fontWeight: 600, color: "var(--crit)" } satisfies CSSProperties,
  count: { fontSize: 12.5, fontWeight: 400, color: "var(--text-secondary)" } satisfies CSSProperties,
} as const;

/** Chevron points right when closed, down when open. */
export function chevron(open: boolean): CSSProperties {
  return {
    flexShrink: 0,
    color: "var(--text-muted)",
    transform: open ? "rotate(90deg)" : "none",
    transition: "transform .12s",
  };
}
