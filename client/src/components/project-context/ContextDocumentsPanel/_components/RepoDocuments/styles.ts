import type { CSSProperties } from "react";

/** Co-located styles for RepoDocuments. */
export const s = {
  list: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-surface)",
    overflow: "hidden",
  } satisfies CSSProperties,
  noMatches: { padding: "28px 14px", textAlign: "center", fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  note: { margin: "10px 0 0", fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
  footer: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 12,
    margin: "16px 0 10px",
    paddingTop: 12,
    borderTop: "1px solid var(--border)",
    fontSize: 12.5,
  } satisfies CSSProperties,
  tokens: { color: "var(--text-secondary)" } satisfies CSSProperties,
  untrusted: { marginLeft: "auto", color: "var(--text-muted)" } satisfies CSSProperties,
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
} as const;
