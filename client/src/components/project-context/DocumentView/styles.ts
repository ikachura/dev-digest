import type { CSSProperties } from "react";

/** Co-located styles for DocumentView (markdown element styles: `.dd-doc-md` in globals.css). */
export const s = {
  message: { margin: 0, padding: "28px 0", textAlign: "center", fontSize: 14, color: "var(--text-secondary)" } satisfies CSSProperties,
  content: { fontSize: 14, color: "var(--text-primary)", overflowWrap: "anywhere" } satisfies CSSProperties,
  warning: {
    marginBottom: 16,
    padding: "12px 14px",
    borderRadius: 8,
    border: "1px solid var(--warn)",
    background: "var(--warn-bg)",
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  warningTitle: { display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, fontWeight: 700, color: "var(--warn)" } satisfies CSSProperties,
  warningBody: { margin: "6px 0 10px", fontSize: 13, lineHeight: 1.45, color: "var(--text-secondary)" } satisfies CSSProperties,
  flags: { margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 8, fontSize: 12.5, fontWeight: 600 } satisfies CSSProperties,
  excerpt: {
    display: "block",
    marginTop: 3,
    padding: "4px 8px",
    borderRadius: 5,
    fontSize: 12,
    fontWeight: 400,
    background: "var(--bg-surface)",
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
} as const;
