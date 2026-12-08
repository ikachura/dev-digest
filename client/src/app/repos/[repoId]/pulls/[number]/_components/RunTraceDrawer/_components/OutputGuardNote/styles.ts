import type { CSSProperties } from "react";

/** Co-located styles for OutputGuardNote. */
export const s = {
  box: {
    marginTop: 14,
    padding: "10px 12px",
    borderRadius: 8,
    border: "1px solid var(--crit)",
    background: "color-mix(in srgb, var(--crit) 10%, transparent)",
    fontSize: 13,
  } satisfies CSSProperties,
  head: { display: "flex", alignItems: "center", gap: 8, fontWeight: 600 } satisfies CSSProperties,
  icon: { color: "var(--crit)", flexShrink: 0 } satisfies CSSProperties,
  list: { margin: "6px 0 0", paddingLeft: 22, lineHeight: 1.6, color: "var(--text-secondary)" } satisfies CSSProperties,
  kind: { color: "var(--text-primary)" } satisfies CSSProperties,
  where: { fontFamily: "var(--font-mono, monospace)", fontSize: 12 } satisfies CSSProperties,
} as const;
