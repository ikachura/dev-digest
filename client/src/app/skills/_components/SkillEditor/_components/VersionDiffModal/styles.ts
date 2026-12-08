import type { CSSProperties } from "react";
import type { DiffLine } from "./helpers";

const LINE_COLORS: Record<DiffLine["kind"], { bg: string; color: string }> = {
  same: { bg: "transparent", color: "var(--text-secondary)" },
  add: { bg: "var(--ok-bg)", color: "var(--ok)" },
  del: { bg: "var(--crit-bg)", color: "var(--crit)" },
};

/** Co-located styles for VersionDiffModal. */
export const s = {
  body: { padding: "14px 24px 20px" } satisfies CSSProperties,
  bodyHead: { display: "flex", alignItems: "baseline", gap: 12, fontSize: 13, marginBottom: 6 } satisfies CSSProperties,
  unchanged: { fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
  added: { color: "var(--ok)" } satisfies CSSProperties,
  removed: { color: "var(--crit)" } satisfies CSSProperties,
  note: { fontSize: 13, color: "var(--text-secondary)", margin: "0 0 10px" } satisfies CSSProperties,
  meta: { margin: "0 0 12px", display: "flex", flexDirection: "column", gap: 6 } satisfies CSSProperties,
  metaRow: { display: "flex", gap: 12, fontSize: 13, alignItems: "baseline" } satisfies CSSProperties,
  metaField: { minWidth: 90, color: "var(--text-secondary)", fontWeight: 600 } satisfies CSSProperties,
  metaValues: { margin: 0, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "baseline" } satisfies CSSProperties,
  metaBefore: {
    color: "var(--crit)",
    background: "var(--crit-bg)",
    padding: "1px 6px",
    borderRadius: 4,
    textDecoration: "line-through",
  } satisfies CSSProperties,
  metaAfter: { color: "var(--ok)", background: "var(--ok-bg)", padding: "1px 6px", borderRadius: 4 } satisfies CSSProperties,
  pre: {
    margin: 0,
    maxHeight: "60vh",
    overflow: "auto",
    fontSize: 12.5,
    lineHeight: 1.55,
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-primary)",
    padding: "8px 0",
  } satisfies CSSProperties,
  line: (kind: DiffLine["kind"]): CSSProperties => ({
    display: "block",
    padding: "0 12px",
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
    background: LINE_COLORS[kind].bg,
    color: LINE_COLORS[kind].color,
  }),
} as const;
