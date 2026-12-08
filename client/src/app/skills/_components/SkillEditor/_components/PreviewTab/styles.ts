import type { CSSProperties } from "react";

/** Co-located styles for PreviewTab (markdown element styles: `.dd-skill-md` in globals.css). */
export const s = {
  wrap: { maxWidth: 820 } satisfies CSSProperties,
  h2: { fontSize: 18, fontWeight: 700 } satisfies CSSProperties,
  subtitle: { fontSize: 13, color: "var(--text-secondary)", margin: "4px 0 16px" } satisfies CSSProperties,
  paper: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
    padding: "18px 22px",
    fontSize: 14,
  } satisfies CSSProperties,
  empty: { color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
