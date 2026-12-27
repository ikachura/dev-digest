import type { CSSProperties } from "react";
import type { DiffLine } from "@/lib/line-diff";

const LINE_LOOK: Record<DiffLine["kind"], CSSProperties> = {
  same: { color: "var(--text-secondary)" },
  add: { background: "var(--ok-bg)", color: "var(--ok)" },
  del: { background: "var(--crit-bg)", color: "var(--crit)" },
};

export const s = {
  warning: {
    padding: "12px 16px",
    fontSize: 13,
    lineHeight: 1.55,
    borderRadius: 8,
    border: "1px solid var(--warn)",
    background: "var(--warn-bg)",
  } satisfies CSSProperties,
  reasons: { margin: 0, padding: 0, listStyle: "none", fontWeight: 600 } satisfies CSSProperties,
  text: { margin: "6px 0", fontSize: 13, overflowWrap: "anywhere" } satisfies CSSProperties,
  label: { margin: "12px 0 4px", fontSize: 13, fontWeight: 600 } satisfies CSSProperties,
  list: { margin: 0, paddingLeft: 18, listStyle: "disc", fontSize: 13, overflowWrap: "anywhere" } satisfies CSSProperties,
  line: (kind: DiffLine["kind"]): CSSProperties => ({ display: "block", ...LINE_LOOK[kind] }),
  casesHead: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    marginBottom: 10,
  } satisfies CSSProperties,
  casesTitle: { margin: 0, fontSize: 14, fontWeight: 700 } satisfies CSSProperties,
} as const;
