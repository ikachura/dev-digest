import type { CSSProperties } from "react";

/** Co-located styles for PanelFrame. */
export const s = {
  /** Positioned, so the hidden aria-live line stays inside the scrolling panel instead of stretching the page. */
  wrap: { position: "relative", maxWidth: 820 } satisfies CSSProperties,
  header: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 6 } satisfies CSSProperties,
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
} as const;
