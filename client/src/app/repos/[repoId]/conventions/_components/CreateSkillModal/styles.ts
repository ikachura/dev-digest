import type { CSSProperties } from "react";

/** Co-located styles for CreateSkillModal. */
export const s = {
  body: { padding: "20px 24px", display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
  footer: { display: "flex", justifyContent: "flex-end", gap: 10 } satisfies CSSProperties,
  sectionTitle: { fontSize: 13, fontWeight: 600, color: "var(--text-secondary)", marginBottom: 8 } satisfies CSSProperties,
  list: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
    maxHeight: 180,
    overflow: "auto",
    padding: "10px 12px",
    border: "1px solid var(--border)",
    borderRadius: 8,
  } satisfies CSSProperties,
  typeRow: { display: "flex", alignItems: "center", gap: 10, fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  bodyHead: { display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 } satisfies CSSProperties,
  textarea: {
    width: "100%",
    minHeight: 260,
    resize: "vertical",
    padding: "10px 12px",
    borderRadius: 7,
    border: "1px solid var(--border-strong)",
    background: "var(--bg-elevated)",
    color: "var(--text-primary)",
    fontSize: 12.5,
    lineHeight: 1.55,
  } satisfies CSSProperties,
  link: {
    background: "none",
    border: "none",
    padding: 0,
    color: "var(--accent-text)",
    fontSize: 12.5,
    cursor: "pointer",
  } satisfies CSSProperties,
  muted: { fontSize: 12.5, color: "var(--text-muted)", marginTop: 6 } satisfies CSSProperties,
  error: { fontSize: 13, color: "var(--crit)" } satisfies CSSProperties,
};
