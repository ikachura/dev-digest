import type { CSSProperties } from "react";
import type { EvalCaseOutcome, EvalTrialResult } from "@devdigest/shared";

export const STATE_LOOK: Record<EvalCaseOutcome, { color: string; bg: string }> = {
  passed: { color: "var(--ok)", bg: "var(--ok-bg)" },
  failed: { color: "var(--crit)", bg: "var(--crit-bg)" },
  incomplete: { color: "var(--warn)", bg: "var(--warn-bg)" },
};

export const WORD_COLOR: Record<EvalTrialResult["expectations"][number], string> = {
  found: "var(--ok)",
  not_flagged: "var(--ok)",
  missed: "var(--crit)",
  flagged: "var(--crit)",
};

export const MATCH_COLOR: Record<EvalTrialResult["findings"][number]["match"], string> = {
  correct: "var(--ok)",
  wrong: "var(--crit)",
  unlabelled: "var(--warn)",
};

export const s = {
  facts: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
    gap: 14,
    margin: "14px 0",
  } satisfies CSSProperties,
  factName: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  factValue: { margin: "2px 0 0", fontSize: 13, fontWeight: 600, overflowWrap: "anywhere" } satisfies CSSProperties,
  text: { margin: "6px 0", fontSize: 13, color: "var(--text-secondary)", overflowWrap: "anywhere" } satisfies CSSProperties,
  error: {
    margin: "8px 0",
    fontSize: 13,
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    color: "var(--crit)",
  } satisfies CSSProperties,
  fold: { margin: "8px 0", fontSize: 13 } satisfies CSSProperties,
  foldTitle: { cursor: "pointer", color: "var(--text-secondary)", overflowWrap: "anywhere" } satisfies CSSProperties,
  case: {
    marginBottom: 14,
    padding: 16,
    borderRadius: 9,
    border: "1px solid var(--border)",
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  caseHead: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 } satisfies CSSProperties,
  caseName: { margin: 0, minWidth: 0, fontSize: 14, fontWeight: 700, overflowWrap: "anywhere" } satisfies CSSProperties,
  label: { margin: "10px 0 4px", fontSize: 13, fontWeight: 600 } satisfies CSSProperties,
  list: {
    margin: "4px 0 10px",
    paddingLeft: 22,
    listStyle: "decimal",
    fontSize: 13,
    lineHeight: 1.6,
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  trial: { marginTop: 12, paddingTop: 2, borderTop: "1px solid var(--border)" } satisfies CSSProperties,
  trialFacts: { marginLeft: 10, fontSize: 12, fontWeight: 400, color: "var(--text-muted)" } satisfies CSSProperties,
  findings: { margin: "4px 0 10px", padding: 0, listStyle: "none" } satisfies CSSProperties,
  finding: { padding: "6px 0", fontSize: 13 } satisfies CSSProperties,
  findingHead: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 } satisfies CSSProperties,
  findingTitle: { minWidth: 0, overflowWrap: "anywhere" } satisfies CSSProperties,
  place: { fontSize: 12, color: "var(--text-secondary)", overflowWrap: "anywhere" } satisfies CSSProperties,
} as const;
