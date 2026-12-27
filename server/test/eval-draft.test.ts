import { describe, it, expect } from 'vitest';
import { checkEvalCase, newSideLines } from '@devdigest/shared';
import { draftFromFinding, type DraftSource } from '../src/modules/evals/draft.domain.js';

const DECIDED = new Date('2026-01-15T12:00:00Z');
const source: DraftSource = {
  finding: {
    id: 'finding-1',
    file: 'src/config.ts',
    startLine: 11,
    endLine: 12,
    severity: 'CRITICAL',
    category: 'security',
    title: 'Hardcoded key',
    acceptedAt: DECIDED,
    dismissedAt: null,
  },
  pull: { title: 'Add a key', body: 'For the demo' },
  patch: '@@ -10,2 +10,3 @@\n   port: 3000,\n+  key: "x",\n   url: y,',
  agentId: 'agent-1',
  caseId: null,
};
const draft = (patch: Partial<DraftSource> = {}) => draftFromFinding({ ...source, ...patch });
const finding = (patch: Partial<DraftSource['finding']>) => ({ finding: { ...source.finding, ...patch } });

describe('draftFromFinding', () => {
  it('fills everything from an accepted finding (AC-3)', () => {
    // the whole form, so that a new field is not forgotten
    expect(draft()).toEqual({
      finding_id: 'finding-1',
      case_id: null,
      agent_id: 'agent-1',
      decision: 'accepted',
      diff_missing: false,
      name: 'Hardcoded key',
      input_diff:
        'diff --git a/src/config.ts b/src/config.ts\n--- a/src/config.ts\n+++ b/src/config.ts\n' +
        source.patch,
      input_meta: { title: 'Add a key', description: 'For the demo' },
      expected_output: [
        {
          type: 'must_find',
          file: 'src/config.ts',
          start_line: 11,
          end_line: 12,
          severity: 'CRITICAL',
          category: 'security',
          title: 'Hardcoded key',
        },
      ],
      notes: null,
    });
  });

  it('can be saved as it is', () => {
    const made = draft()!;
    // the diff has the headers that the parser needs
    expect(checkEvalCase(made, newSideLines(made.input_diff))).toEqual([]);
  });

  it('makes must_not_flag from a dismissed finding (AC-3)', () => {
    const made = draft(finding({ acceptedAt: null, dismissedAt: DECIDED }))!;
    // the form explains what a dismissal proves
    expect(made.decision).toBe('dismissed');
    // the agent must not report it again
    expect(made.expected_output.map((e) => e.type)).toEqual(['must_not_flag']);
  });

  it('makes nothing without a decision', () => {
    // there is no type to choose
    expect(draft(finding({ acceptedAt: null }))).toBeNull();
  });

  it('has no agent when it no longer exists (AC-6)', () => {
    // the user has to choose one
    expect(draft({ agentId: null })).toMatchObject({ agent_id: null, diff_missing: false });
  });

  it.each([null, ''])('has an empty diff and says so when the patch is %j (AC-7)', (patch) => {
    // headers without a hunk would look like a diff
    expect(draft({ patch })).toMatchObject({ input_diff: '', diff_missing: true });
  });

  it('turns reversed lines around and leaves out unknown labels', () => {
    const [row] = draft(
      finding({ startLine: 12, endLine: 11, severity: 'huge', category: 'other' }),
    )!.expected_output;
    // a case with reversed lines or an unknown label cannot be saved
    expect(row).toEqual({
      type: 'must_find',
      file: 'src/config.ts',
      start_line: 11,
      end_line: 12,
      title: 'Hardcoded key',
    });
  });

  it('names the case that the finding already has (AC-8)', () => {
    // the form opens it instead of making a second one
    expect(draft({ caseId: 'case-1' })?.case_id).toBe('case-1');
  });
});
