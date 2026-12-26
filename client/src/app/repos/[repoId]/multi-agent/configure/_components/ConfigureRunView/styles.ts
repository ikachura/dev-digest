import type { CSSProperties } from "react";

/** Number and gap of a step: what follows the steps starts below their content. */
const STEP_INDENT = 36;

export const s = {
  page: { padding: "32px 32px 44px", maxWidth: 800, margin: "0 auto" } satisfies CSSProperties,
  h1: { fontSize: 24, fontWeight: 700, letterSpacing: "-0.02em" } satisfies CSSProperties,
  subtitle: { fontSize: 14, color: "var(--text-secondary)", marginTop: 6, lineHeight: 1.5 } satisfies CSSProperties,
  stack: { display: "flex", flexDirection: "column", gap: 16, marginTop: 24 } satisfies CSSProperties,
  notice: { fontSize: 13, color: "var(--warn)", marginTop: 16 } satisfies CSSProperties,
  step: { display: "flex", gap: STEP_INDENT - 24, marginTop: 26 } satisfies CSSProperties,
  stepNumber: (waiting: boolean): CSSProperties => ({
    width: 24,
    height: 24,
    flexShrink: 0,
    display: "grid",
    placeItems: "center",
    borderRadius: "50%",
    fontSize: 12,
    fontWeight: 600,
    background: waiting ? "var(--bg-hover)" : "var(--accent-bg)",
    color: waiting ? "var(--text-muted)" : "var(--accent-text)",
  }),
  stepBody: { flex: 1, minWidth: 0 } satisfies CSSProperties,
  stepHead: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 } satisfies CSSProperties,
  stepTitle: (waiting = false): CSSProperties => ({
    display: "block",
    fontSize: 14,
    fontWeight: 600,
    lineHeight: "24px", // as high as the number next to it
    marginBottom: 10,
    color: waiting ? "var(--text-secondary)" : undefined,
  }),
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
  warning: { display: "flex", alignItems: "center", gap: 8, fontSize: 13, margin: `18px 0 0 ${STEP_INDENT}px` } satisfies CSSProperties,
  // The button is a column with its limit and error text below, so align to the top.
  actions: { display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 14, margin: `22px 0 0 ${STEP_INDENT}px` } satisfies CSSProperties,
  totals: {
    display: "flex",
    flexDirection: "column",
    gap: 2,
    paddingTop: 8,
    fontSize: 12.5,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
};
