import type { CSSProperties } from "react";

export const s = {
  page: { padding: "32px 32px 44px", maxWidth: 800, margin: "0 auto" } satisfies CSSProperties,
  h1: { fontSize: 24, fontWeight: 700, letterSpacing: "-0.02em" } satisfies CSSProperties,
  subtitle: { fontSize: 14, color: "var(--text-secondary)", marginTop: 6, lineHeight: 1.5 } satisfies CSSProperties,
  stack: { display: "flex", flexDirection: "column", gap: 16, marginTop: 24 } satisfies CSSProperties,
  notice: { fontSize: 13, color: "var(--warn)", marginTop: 16 } satisfies CSSProperties,
  step: { marginTop: 26 } satisfies CSSProperties,
  stepHead: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 } satisfies CSSProperties,
  stepTitle: { display: "block", fontSize: 14, fontWeight: 600, marginBottom: 10 } satisfies CSSProperties,
  field: { display: "block", maxWidth: 460 } satisfies CSSProperties,
  text: { fontSize: 14, color: "var(--text-secondary)" } satisfies CSSProperties,
  link: { color: "var(--accent)" } satisfies CSSProperties,
  selectAll: {
    background: "none",
    border: "none",
    padding: 0,
    marginBottom: 10,
    fontSize: 13,
    color: "var(--accent)",
    cursor: "pointer",
  } satisfies CSSProperties,
  empty: { border: "1px dashed var(--border-strong)", borderRadius: 8 } satisfies CSSProperties,
  warning: { display: "flex", alignItems: "center", gap: 8, fontSize: 13, marginTop: 18 } satisfies CSSProperties,
  // The button is a column with its limit and error text below, so align to the top.
  actions: { display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 14, marginTop: 22 } satisfies CSSProperties,
  totals: {
    display: "flex",
    flexDirection: "column",
    gap: 2,
    paddingTop: 8,
    fontSize: 12.5,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
};
