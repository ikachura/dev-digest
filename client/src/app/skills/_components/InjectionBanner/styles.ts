import type { CSSProperties } from "react";

/** Co-located styles for InjectionBanner. */
export const s = {
  /** Full-width strip on top of the editor, like a page-level system message. */
  strip: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    minHeight: 44,
    padding: "6px 16px 6px 28px",
    background: "color-mix(in srgb, var(--crit) 12%, transparent)",
    borderBottom: "1px solid color-mix(in srgb, var(--crit) 55%, transparent)",
    flexShrink: 0,
    minWidth: 0,
  } satisfies CSSProperties,
  icon: { color: "var(--crit)", flexShrink: 0 } satisfies CSSProperties,
  title: {
    fontSize: 12,
    fontWeight: 700,
    letterSpacing: "0.04em",
    textTransform: "uppercase",
    color: "var(--crit)",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  text: {
    flex: 1,
    minWidth: 0,
    fontSize: 13,
    color: "var(--text-secondary)",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  } satisfies CSSProperties,
  details: { flexShrink: 0, color: "var(--crit)" } satisfies CSSProperties,
  modalBody: { padding: "20px 24px" } satisfies CSSProperties,
  footer: { display: "flex", justifyContent: "flex-end" } satisfies CSSProperties,
} as const;
