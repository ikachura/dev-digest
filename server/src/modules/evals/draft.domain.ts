import { EvalExpectation, type EvalCaseDraft } from '@devdigest/shared';

/** What is stored about a finding, its pull request and its agent. */
export interface DraftSource {
  finding: {
    id: string;
    file: string;
    startLine: number;
    endLine: number;
    severity: string;
    category: string;
    title: string;
    acceptedAt: Date | null;
    dismissedAt: Date | null;
  };
  pull: { title: string; body: string | null };
  /** Stored patch of the finding's file; null when there is none. */
  patch: string | null;
  /** Null when the agent of the review no longer exists. */
  agentId: string | null;
  /** The case that the finding already has. */
  caseId: string | null;
}

/** The case form filled from a finding (SPEC-11 AC-3); null when nobody has decided on it. */
export function draftFromFinding(source: DraftSource): EvalCaseDraft | null {
  const { finding, pull, patch, agentId, caseId } = source;
  if (!finding.acceptedAt && !finding.dismissedAt) return null;
  const decision = finding.acceptedAt ? 'accepted' : 'dismissed';
  // The columns are free text; an unknown label is left out.
  const severity = EvalExpectation.shape.severity.safeParse(finding.severity).data;
  const category = EvalExpectation.shape.category.safeParse(finding.category).data;
  return {
    finding_id: finding.id,
    case_id: caseId,
    agent_id: agentId,
    decision,
    diff_missing: !patch,
    name: finding.title,
    input_diff: patch ? fileDiff(finding.file, patch) : '',
    input_meta: { title: pull.title, description: pull.body },
    expected_output: [
      {
        type: decision === 'accepted' ? 'must_find' : 'must_not_flag',
        file: finding.file,
        // Reversed lines of a finding are the same range, but a case may not have them.
        start_line: Math.min(finding.startLine, finding.endLine),
        end_line: Math.max(finding.startLine, finding.endLine),
        ...(severity ? { severity } : {}),
        ...(category ? { category } : {}),
        title: finding.title,
      },
    ],
    notes: null,
  };
}

/** A stored patch has hunks only; the parser needs the git headers. */
function fileDiff(path: string, patch: string): string {
  return [`diff --git a/${path} b/${path}`, `--- a/${path}`, `+++ b/${path}`, patch].join('\n');
}
