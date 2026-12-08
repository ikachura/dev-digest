import type { CSSProperties } from "react";

/** Co-located styles for AddSkillModal. */
export const s = {
  /** flow-root keeps the tabs' negative margin inside, so minHeight is exact. */
  root: (minHeight: number | undefined): CSSProperties => ({ display: "flow-root", minHeight }),
  tabs: { margin: "-4px 0 0" } satisfies CSSProperties,
  body: { padding: "20px 24px" } satisfies CSSProperties,
  footer: { display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 10 } satisfies CSSProperties,
  missing: { marginRight: "auto", fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
  error: { marginTop: 16, fontSize: 13, color: "var(--crit)" } satisfies CSSProperties,
} as const;
