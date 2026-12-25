import type { CSSProperties } from "react";

/** Co-located styles for BriefCard and its private children. */
export const s = {
  block: {
    display: "flex",
    flexDirection: "column",
    gap: 12,
    minWidth: 0,
    /** Inherited by the banner too: a long path in a text wraps. */
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  /** SectionLabel has its own 14px bottom margin. */
  header: { marginBottom: -12 } satisfies CSSProperties,
  stack: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  text: { margin: 0, fontSize: 14, lineHeight: 1.55, color: "var(--text-secondary)" } satisfies CSSProperties,
  muted: { margin: 0, fontSize: 13, lineHeight: 1.5, color: "var(--text-muted)" } satisfies CSSProperties,
  start: { alignSelf: "flex-start" } satisfies CSSProperties,
  notice: (tone: "error" | "warn" | "info"): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 10,
    margin: 0,
    padding: "9px 12px",
    borderRadius: 6,
    fontSize: 13,
    lineHeight: 1.45,
    border: `1px solid var(${tone === "error" ? "--crit" : tone === "warn" ? "--warn" : "--border"})`,
    background: `var(${tone === "error" ? "--crit-bg" : tone === "warn" ? "--warn-bg" : "--bg-surface"})`,
    color: "var(--text-primary)",
  }),
  noticeText: { flex: "1 1 200px", minWidth: 0, margin: 0 } satisfies CSSProperties,
  warnIcon: { color: "var(--warn)", flexShrink: 0 } satisfies CSSProperties,
  link: { color: "var(--accent-text)", fontWeight: 500 } satisfies CSSProperties,
  /* ---- "Made without" ---- */
  missingTitle: { margin: "0 0 4px", fontSize: 12.5, fontWeight: 600, color: "var(--text-secondary)" } satisfies CSSProperties,
  missingList: {
    margin: 0,
    paddingLeft: 18,
    listStyle: "disc",
    fontSize: 12.5,
    lineHeight: 1.6,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  missingRefs: { color: "var(--text-secondary)" } satisfies CSSProperties,
} as const;
