import type { CSSProperties } from "react";
import type { ConventionStatus } from "@devdigest/shared";

const BORDER: Record<ConventionStatus, string> = {
  accepted: "var(--ok)",
  rejected: "var(--crit)",
  pending: "var(--border-strong)",
};

/** Co-located styles for ConventionCard. */
export const s = {
  card: (status: ConventionStatus): CSSProperties => ({
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) 200px",
    gap: 20,
    padding: "18px 22px",
    border: "1px solid var(--border)",
    borderLeft: `3px solid ${BORDER[status]}`,
    borderRadius: 12,
    background: "var(--bg-surface)",
    opacity: status === "rejected" ? 0.65 : 1,
    transition: "opacity .15s",
  }),
  main: { minWidth: 0, display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  ruleRow: { display: "flex", alignItems: "flex-start", gap: 8 } satisfies CSSProperties,
  rule: {
    flex: 1,
    margin: 0,
    fontSize: 15,
    fontWeight: 600,
    fontStyle: "italic",
    lineHeight: 1.4,
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  editBox: { display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  textarea: {
    width: "100%",
    resize: "vertical",
    padding: "8px 10px",
    borderRadius: 7,
    border: "1px solid var(--border-strong)",
    background: "var(--bg-elevated)",
    color: "var(--text-primary)",
    fontSize: 14,
    fontFamily: "inherit",
  } satisfies CSSProperties,
  editActions: { display: "flex", gap: 8 } satisfies CSSProperties,
  evidence: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    overflow: "hidden",
    background: "var(--code-bg)",
  } satisfies CSSProperties,
  evidenceHead: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "6px 8px 6px 14px",
    borderBottom: "1px solid var(--border)",
    fontSize: 12.5,
  } satisfies CSSProperties,
  evidenceLink: {
    flex: 1,
    minWidth: 0,
    color: "var(--text-secondary)",
    textDecoration: "none",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  snippet: {
    margin: 0,
    padding: "12px 16px",
    fontSize: 12.5,
    lineHeight: 1.6,
    overflowX: "auto",
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  confidenceRow: { display: "flex", alignItems: "center", gap: 12, fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
  confidenceBar: { width: 140 } satisfies CSSProperties,
  confidenceNum: { color: "var(--text-secondary)" } satisfies CSSProperties,
  actions: { display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
};
