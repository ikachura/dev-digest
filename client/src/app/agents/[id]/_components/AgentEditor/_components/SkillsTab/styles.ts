import type { CSSProperties } from "react";

/** Co-located styles for SkillsTab. */
export const s = {
  /** Positioned, so the hidden aria-live line stays inside the scrolling panel instead of stretching the page. */
  wrap: { position: "relative", maxWidth: 820 } satisfies CSSProperties,
  header: { display: "flex", alignItems: "center", gap: 12, marginBottom: 6 } satisfies CSSProperties,
  h2: { fontSize: 18, fontWeight: 700 } satisfies CSSProperties,
  filter: { marginLeft: "auto", width: 240 } satisfies CSSProperties,
  hint: { fontSize: 13, color: "var(--text-secondary)", marginBottom: 16, lineHeight: 1.5 } satisfies CSSProperties,
  list: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-surface)",
    overflow: "hidden",
  } satisfies CSSProperties,
  skeletonRow: { padding: "12px 14px", borderBottom: "1px solid var(--border)" } satisfies CSSProperties,
  noMatches: { padding: "28px 14px", textAlign: "center", fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  srOnly: {
    position: "absolute",
    width: 1,
    height: 1,
    padding: 0,
    margin: -1,
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    whiteSpace: "nowrap",
    border: 0,
  } satisfies CSSProperties,
  emptyLink: { color: "var(--accent-text)", textDecoration: "underline", whiteSpace: "nowrap" } satisfies CSSProperties,
} as const;
