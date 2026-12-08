import type { ConventionCandidate, ConventionStatus } from "@devdigest/shared";

/** Confidence bar colour: ≥ 0.8 ok (green), ≥ 0.6 warn (amber), else crit. */
export function confidenceColor(confidence: number): string {
  if (confidence >= 0.8) return "var(--ok)";
  if (confidence >= 0.6) return "var(--warn)";
  return "var(--crit)";
}

/** Status of a candidate (rows written before HW2 only had `accepted`). */
export function statusOf(c: ConventionCandidate): ConventionStatus {
  return c.status ?? (c.accepted ? "accepted" : "pending");
}

/** Clicking the active decision again returns the candidate to pending. */
export function nextStatus(current: ConventionStatus, clicked: "accepted" | "rejected"): ConventionStatus {
  return current === clicked ? "pending" : clicked;
}

/** "src/a.ts:12-18" · "src/a.ts:12" · "src/a.ts" (no lines known). */
export function evidenceLabel(c: ConventionCandidate): string {
  const start = c.evidence_start_line;
  const end = c.evidence_end_line;
  if (start == null) return c.evidence_path;
  return end != null && end !== start ? `${c.evidence_path}:${start}-${end}` : `${c.evidence_path}:${start}`;
}
