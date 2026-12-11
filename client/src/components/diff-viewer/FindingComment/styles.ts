import type { CSSProperties } from "react";

/** Co-located styles for FindingComment. */
export const s = {
  card: (sevColor: string, muted: boolean): CSSProperties => ({
    // Left rail via longhands ONLY — never mixed with the `borderColor` /
    // `border` shorthands (React warns "Updating borderColor borderLeftColor").
    borderLeftWidth: 3,
    borderLeftStyle: "solid",
    borderLeftColor: sevColor,
    borderRadius: 6,
    background: "var(--bg-elevated)",
    boxShadow: "0 0 0 1px var(--border)",
    overflow: "hidden",
    opacity: muted ? 0.6 : 1,
    transition: "opacity .2s",
  }),
  header: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    width: "100%",
    padding: "8px 12px",
    background: "transparent",
    border: "none",
    cursor: "pointer",
    textAlign: "left",
    color: "inherit",
    font: "inherit",
  } satisfies CSSProperties,
  title: {
    fontSize: 13,
    fontWeight: 600,
    color: "var(--text-primary)",
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  acceptedTag: { fontSize: 12, fontWeight: 600, color: "var(--ok)" } satisfies CSSProperties,
  chevron: (expanded: boolean): CSSProperties => ({
    color: "var(--text-muted)",
    transform: expanded ? "rotate(180deg)" : "none",
    transition: "transform .15s",
    flexShrink: 0,
  }),
  body: { padding: "0 12px 12px" } satisfies CSSProperties,
  metaRow: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    fontSize: 12,
    color: "var(--text-muted)",
    marginBottom: 8,
  } satisfies CSSProperties,
  prose: {
    fontSize: 13,
    lineHeight: 1.55,
    color: "var(--text-secondary)",
    wordBreak: "break-word",
  } satisfies CSSProperties,
  fixBox: {
    marginTop: 10,
    padding: "8px 10px",
    borderRadius: 6,
    background: "var(--bg-surface)",
    boxShadow: "inset 0 0 0 1px var(--border)",
  } satisfies CSSProperties,
  fixLabel: {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: "0.05em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
    marginBottom: 6,
  } satisfies CSSProperties,
  actions: { display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" } satisfies CSSProperties,
} as const;
