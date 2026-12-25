/**
 * The shape of the model's answer and what is taken from it (SPEC-03). The model can
 * choose files and lines from the ones it was given; it can never add one.
 */
import { z } from 'zod';
import { IntentRiskKind, RiskSeverity, type PrBrief } from '@devdigest/shared';
import { cleanText } from '../onboarding/tour.domain.js';
import { REVIEW_FOCUS_LIMIT, RISK_FILES_LIMIT, RISKS_LIMIT } from './constants.js';
import type { AllowedFiles } from './known-lines.domain.js';
import { checkReferences } from './references.domain.js';

/** No limits here: a list that is too long must not cost the whole answer. */
export const BriefAnswer = z.object({
  summary: z.string(),
  risks: z.array(
    z.object({
      title: z.string(),
      severity: RiskSeverity,
      kind: IntentRiskKind,
      explanation: z.string(),
      files: z.array(z.string()),
    }),
  ),
  review_focus: z.array(z.object({ file: z.string(), line: z.number(), reason: z.string() })),
});
export type BriefAnswer = z.infer<typeof BriefAnswer>;

export type CheckedAnswer = Pick<PrBrief, 'summary' | 'risks' | 'review_focus' | 'left_out'>;

/** The answer with confirmed files and lines only, or null when it has no summary. */
export function applyAnswer(answer: BriefAnswer, allowed: AllowedFiles): CheckedAnswer | null {
  const summary = cleanProse(answer.summary);
  if (!summary) return null;
  const check = (text: string) => checkReferences(text, allowed);

  // An item without a text says nothing, so it counts as not named (D19).
  const namedRisks = answer.risks
    .map((risk) => ({ ...risk, title: cleanProse(risk.title), explanation: cleanProse(risk.explanation) }))
    .filter((risk) => risk.title && risk.explanation);
  const risks = namedRisks
    .map(({ kind, title, explanation, severity, files }) => ({
      kind,
      title: check(title),
      explanation: check(explanation),
      severity,
      // Compared as given: cleaning could turn an invented path into a real one (D18).
      file_refs: [...new Set(files)].filter((file) => allowed.has(file)).slice(0, RISK_FILES_LIMIT),
    }))
    .filter((risk) => risk.file_refs.length > 0)
    .sort((a, b) => severityRank(a.severity) - severityRank(b.severity))
    .slice(0, RISKS_LIMIT);

  const namedFocus = answer.review_focus
    .map((item) => ({ ...item, reason: cleanProse(item.reason) }))
    .filter((item) => item.reason);
  const focus = new Map<string, PrBrief['review_focus'][number]>();
  for (const { file, line, reason } of namedFocus) {
    const known = allowed.get(file);
    const nearest = known && nearestLine(known.lines, line);
    if (nearest === undefined) continue;
    const key = `${nearest}:${file}`;
    if (!focus.has(key)) {
      focus.set(key, { file, line: nearest, reason: check(reason), source: known!.source });
    }
  }

  return {
    summary: check(summary),
    risks,
    review_focus: [...focus.values()].slice(0, REVIEW_FOCUS_LIMIT),
    left_out: {
      risks: namedRisks.length > 0 && risks.length === 0,
      review_focus: namedFocus.length > 0 && focus.size === 0,
    },
  };
}

function severityRank(severity: RiskSeverity): number {
  return RiskSeverity.options.indexOf(severity);
}

/** `lines` are sorted; of two equally near ones the lower wins. */
function nearestLine(lines: number[], line: number): number | undefined {
  const above = lines.find((n) => n >= line);
  const below = lines.filter((n) => n < line).at(-1);
  if (above === undefined || below === undefined) return above ?? below;
  return line - below <= above - line ? below : above;
}

/**
 * Plain text on one line. Invisible characters go too: inside of a path they would hide
 * it from the reference check (D18).
 */
function cleanProse(text: string): string {
  return cleanText(text)
    .replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, '')
    .replace(/\s+/g, ' ')
    .replace(/\p{Cc}/gu, '')
    .trim();
}
