import type { CSSProperties } from "react";

export const s = {
  page: { position: "relative", padding: "24px 32px 44px", maxWidth: 1400, margin: "0 auto" } satisfies CSSProperties,
  loading: { position: "relative", display: "flex", flexDirection: "column", gap: 20 } satisfies CSSProperties,
  notice: {
    marginBottom: 14,
    padding: "10px 14px",
    fontSize: 13,
    borderRadius: 8,
    border: "1px solid var(--warn)",
    background: "var(--warn-bg)",
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  link: { display: "block", marginTop: 12, color: "var(--accent-text)" } satisfies CSSProperties,
} as const;
