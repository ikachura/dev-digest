import { describe, it, expect } from 'vitest';
import { EvalCaseInput } from '@devdigest/shared';
import { checkEvalCase } from '../src/vendor/shared/eval-rules.js';
import { newSideLines } from '../src/vendor/shared/diff-parser.js';
import { EVAL_SEED_CASES } from '../src/db/seed-eval-cases.js';

/** SPEC-11 — the curated eval cases of General Reviewer. */

const cases = EVAL_SEED_CASES;
const byName = cases.map((c) => [c.name, c] as const);

/** Shapes of real keys. */
const KEY_PATTERNS = [
  /\bsk-[\w-]{8,}/,
  /sk_live_[0-9a-zA-Z]{24,}/,
  /gh[a-z]_[0-9a-zA-Z]{16,}/,
  /github_pat_/,
  /AKIA[0-9A-Z]{8,}/,
  /AIza[\w-]{8,}/,
  /xox[a-z]-/,
  /-----BEGIN/,
];
/** Any longer text in quotes that is given to a key, token or password. */
const ASSIGNED_SECRET = /\b\w*(?:key|token|secret|password)\w*['"]?\s*[:=]\s*(['"`])([^'"`]{8,})\1/gi;

/** Declared and counted lines of each hunk. */
function hunksOf(diff: string) {
  const hunks: { declared: number[]; counted: number[] }[] = [];
  for (const line of diff.replace(/\n$/, '').split('\n')) {
    const header = /^@@ -\d+,(\d+) \+\d+,(\d+) @@/.exec(line);
    const hunk = hunks[hunks.length - 1];
    if (header) hunks.push({ declared: [+header[1]!, +header[2]!], counted: [0, 0] });
    else if (/^(diff --git|new file mode|--- |\+\+\+ )/.test(line)) continue;
    else if (hunk && /^[ +-]/.test(line)) {
      if (line[0] !== '+') hunk.counted[0]!++;
      if (line[0] !== '-') hunk.counted[1]!++;
    } else throw new Error(`not a line of a unified diff: ${JSON.stringify(line)}`);
  }
  return hunks;
}

describe('the curated set (AC-66)', () => {
  it('has 10 different cases', () => {
    // exactly ten, as the spec asks
    expect(cases).toHaveLength(10);
    // the seed adds by id, so ids are unique
    expect(new Set(cases.map((c) => c.id)).size).toBe(10);
    // names tell the cases apart in lists
    expect(new Set(cases.map((c) => c.name)).size).toBe(10);
  });

  it('has cases with a problem and cases without one', () => {
    const withProblem = cases.filter((c) => c.expected_output.some((e) => e.type === 'must_find'));
    // enough problems to measure recall
    expect(withProblem.length).toBeGreaterThanOrEqual(6);
    // enough clean cases to measure false findings
    expect(cases.length - withProblem.length).toBeGreaterThanOrEqual(3);
  });

  it('has at least 3 real findings with their source PR', () => {
    const real = cases.filter(
      (c) =>
        /^Source: ikachura\/dev-digest#\d+/.test(c.notes) &&
        c.expected_output.some((e) => e.type === 'must_find'),
    );
    // the PR stands in the notes of the case
    expect(real.length).toBeGreaterThanOrEqual(3);
  });

  it.each(byName)('%s: can be saved', (_name, c) => {
    // the same contract as the API; an id that is not a UUID would stop the seed
    expect(EvalCaseInput.extend({ id: EvalCaseInput.shape.finding_id }).safeParse(c).success).toBe(true);
    // the same rules as the API and the form
    expect(checkEvalCase(c, newSideLines(c.input_diff))).toEqual([]);
  });

  it.each(byName)('%s: the diff is valid and the labels are tight', (_name, c) => {
    const hunks = hunksOf(c.input_diff);
    // a diff without a hunk would pass the next check unseen
    expect(hunks.length).toBeGreaterThan(0);
    // hunk headers count the lines that follow
    expect(hunks.map((h) => h.counted)).toEqual(hunks.map((h) => h.declared));

    const { files } = newSideLines(c.input_diff);
    for (const e of c.expected_output) {
      // a label is one to four lines, never a whole hunk
      expect(e.end_line - e.start_line).toBeLessThan(4);
      // both ends are lines of the diff, so a shifted label is noticed
      expect([files.get(e.file)?.has(e.start_line), files.get(e.file)?.has(e.end_line)]).toEqual([true, true]);
    }
  });
});

describe('no secrets in the curated set (AC-68)', () => {
  it.each(byName)('%s', (_name, c) => {
    const text = [c.name, c.notes, c.input_meta.title, c.input_meta.description, c.input_diff].join('\n');
    // nothing looks like a key that a provider issues
    expect(KEY_PATTERNS.filter((pattern) => pattern.test(text))).toEqual([]);
    const assigned = [...text.matchAll(ASSIGNED_SECRET)].map((match) => match[2]!);
    // every value given to a key or a password says that it is fake
    expect(assigned.filter((value) => !value.includes('DEMO_ONLY'))).toEqual([]);
  });

  it('the search finds the two fake values', () => {
    const all = cases.map((c) => c.input_diff).join('\n');
    // otherwise the check above could pass because it finds nothing at all
    expect([...all.matchAll(ASSIGNED_SECRET)].map((match) => match[2])).toEqual([
      'DEMO_ONLY-payments-admin',
      'sk_live_DEMO_ONLY_not_a_real_key',
    ]);
  });
});
