/* Pure display helpers for IntentCard — no React. The confidence cap itself is
   a server rule (`applyIntentGate`, server/src/modules/intent/helpers.ts);
   `isCapped` only decides whether the card shows the "capped" note. */
import type { IntentBasis, IntentConfidence, IntentRiskKind, IntentSource } from "@devdigest/shared";
import type { IconName } from "@devdigest/ui";
import { RISK_ICONS, RISK_TONES } from "../../constants";
import { SOURCE_STATUS_ORDER } from "./constants";

export type ConfidenceTone = "ok" | "warn" | "danger";

/** i18n key (under `brief.intent`) of the basis badge. */
export function basisLabelKey(basis: IntentBasis): `basis.${IntentBasis}` {
  return `basis.${basis}`;
}

export function confidenceTone(confidence: IntentConfidence): ConfidenceTone {
  if (confidence === "high") return "ok";
  if (confidence === "medium") return "warn";
  return "danger";
}

const LINKED_KINDS: ReadonlySet<IntentSource["kind"]> = new Set(["issue", "repo_doc", "external_doc"]);

/** True when a linked issue or doc was detected but not read (used/truncated). */
export function isCapped(sources: readonly IntentSource[] | null | undefined): boolean {
  return (sources ?? []).some(
    (s) => LINKED_KINDS.has(s.kind) && s.status !== "used" && s.status !== "truncated",
  );
}

/** Number of changed files the intent does not explain. */
export function driftCount(unexplained: readonly string[] | null | undefined): number {
  return unexplained?.length ?? 0;
}

/** used → truncated → not found → not fetched → error; stable within a status. */
export function sortSources(sources: readonly IntentSource[] | null | undefined): IntentSource[] {
  return [...(sources ?? [])].sort(
    (a, b) => SOURCE_STATUS_ORDER[a.status] - SOURCE_STATUS_ORDER[b.status],
  );
}

export function riskIcon(kind: IntentRiskKind): IconName {
  return RISK_ICONS[kind] ?? "Tag";
}

export function riskTone(kind: IntentRiskKind): (typeof RISK_TONES)[IntentRiskKind] {
  return RISK_TONES[kind] ?? RISK_TONES.other;
}
