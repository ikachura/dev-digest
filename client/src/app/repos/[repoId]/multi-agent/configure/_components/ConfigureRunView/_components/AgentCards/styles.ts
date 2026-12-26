import type { CSSProperties } from "react";

export const s = {
  list: { display: "flex", flexDirection: "column", gap: 10, listStyle: "none", padding: 0 } satisfies CSSProperties,
  card: (checked: boolean): CSSProperties => ({
    padding: "14px 16px",
    borderRadius: 8,
    border: "1px solid " + (checked ? "var(--accent)" : "var(--border)"),
    background: "var(--bg-elevated)",
  }),
  body: { display: "flex", flex: 1, minWidth: 0, gap: 12, alignItems: "flex-start" } satisfies CSSProperties,
  text: { flex: 1, minWidth: 0, overflowWrap: "anywhere" } satisfies CSSProperties,
  name: { fontSize: 14, fontWeight: 600, color: "var(--text-primary)", marginRight: 8 } satisfies CSSProperties,
  disabled: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  description: { display: "block", fontSize: 13, color: "var(--text-muted)", marginTop: 3 } satisfies CSSProperties,
  estimate: { fontSize: 12, color: "var(--text-muted)", whiteSpace: "nowrap" } satisfies CSSProperties,
};
