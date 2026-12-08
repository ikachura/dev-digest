import type { CSSProperties } from "react";

/** Co-located styles for SkillRow. */
export const s = {
  row: (opts: { dragging: boolean; disabled: boolean }): CSSProperties => ({
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 12,
    rowGap: 4,
    padding: "10px 14px",
    borderBottom: "1px solid var(--border)",
    background: opts.dragging ? "var(--bg-hover)" : "transparent",
    opacity: opts.dragging ? 0.6 : opts.disabled ? 0.55 : 1,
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
  name: { fontSize: 13, color: "var(--text-primary)", whiteSpace: "nowrap" } satisfies CSSProperties,
  disabledHint: { fontSize: 12, color: "var(--text-muted)", fontStyle: "italic" } satisfies CSSProperties,
  badge: { marginLeft: "auto" } satisfies CSSProperties,
  position: { minWidth: 24, textAlign: "right", fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  /** Own line under the name: handle (20) + gap (12) + checkbox (16) + gap (10). */
  unsafe: {
    flexBasis: "100%",
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 5,
    paddingLeft: 58,
    fontSize: 12,
    color: "var(--crit)",
  } satisfies CSSProperties,
  unsafeLink: { color: "var(--crit)", textDecoration: "underline", fontWeight: 600 } satisfies CSSProperties,
} as const;
