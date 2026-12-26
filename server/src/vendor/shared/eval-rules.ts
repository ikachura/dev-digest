// Type imports only: the client loads this file at run time, and Next cannot resolve
// a neighbour written as `./x.js`.
import type { EvalCaseInput } from './contracts/eval-ci.js';
import type { NewSideLines } from './diff-parser.js';

export const EVAL_LIMITS = {
  /** UTF-8 bytes of the diff of a case. */
  diff_bytes: 64 * 1024,
  /** Expectations of a case. */
  expectations: 20,
  /** Cases of an agent. */
  cases: 50,
} as const;

/** Why a case cannot be saved. Row problems carry the index of their expectation. */
export type EvalCaseProblem =
  | {
      code:
        | 'name_empty'
        | 'diff_too_large'
        | 'diff_unreadable'
        | 'forbidden_characters'
        | 'diff_without_hunks'
        | 'too_many_expectations';
    }
  | { code: 'lines_reversed' | 'outside_diff' | 'contradiction'; index: number };

/** NUL and lone surrogates: Postgres refuses them in `text` and `jsonb`. */
const FORBIDDEN = /[\0\p{Cs}]/u;

/**
 * Every reason why a case cannot be saved (SPEC-11 AC-14); an empty list = it can.
 * Used by the API, the case form and the test of the curated set.
 *
 * @param newSide `newSideLines(input.input_diff)`
 */
export function checkEvalCase(
  input: Pick<EvalCaseInput, 'name' | 'input_diff' | 'input_meta' | 'expected_output' | 'notes'>,
  newSide: NewSideLines,
): EvalCaseProblem[] {
  const problems: EvalCaseProblem[] = [];
  const { name, input_diff: diff, input_meta: meta, expected_output: rows, notes } = input;

  if (name.trim() === '') problems.push({ code: 'name_empty' });

  // A character is at least 1 byte, so a longer text needs no encoding.
  const tooLarge =
    diff.length > EVAL_LIMITS.diff_bytes ||
    new TextEncoder().encode(diff).length > EVAL_LIMITS.diff_bytes;
  const hasHunk = [...newSide.files.values()].some((lines) => lines.size > 0);
  if (tooLarge) problems.push({ code: 'diff_too_large' });
  else if (newSide.unreadable) problems.push({ code: 'diff_unreadable' });
  else if (!hasHunk) problems.push({ code: 'diff_without_hunks' });

  const texts = [name, diff, meta.title, meta.description, notes];
  for (const row of rows) texts.push(row.file, row.title);
  if (texts.some((text) => text != null && FORBIDDEN.test(text))) {
    problems.push({ code: 'forbidden_characters' });
  }

  // Too many rows are not checked one by one: that is quadratic.
  if (rows.length > EVAL_LIMITS.expectations) {
    problems.push({ code: 'too_many_expectations' });
    return problems;
  }

  const diffIsUsable = !tooLarge && !newSide.unreadable && hasHunk;
  rows.forEach((row, index) => {
    if (row.start_line > row.end_line) {
      problems.push({ code: 'lines_reversed', index });
      return;
    }
    if (diffIsUsable && !hasLineBetween(newSide.files.get(row.file), row)) {
      problems.push({ code: 'outside_diff', index });
    }
    const contradicts = rows.some(
      (other) =>
        other.type !== row.type &&
        other.file === row.file &&
        other.start_line <= other.end_line &&
        other.start_line <= row.end_line &&
        row.start_line <= other.end_line,
    );
    if (contradicts) problems.push({ code: 'contradiction', index });
  });
  return problems;
}

/** Goes through the lines of the diff, never through the range: a range has any size. */
function hasLineBetween(
  lines: Set<number> | undefined,
  range: { start_line: number; end_line: number },
): boolean {
  for (const n of lines ?? []) if (n >= range.start_line && n <= range.end_line) return true;
  return false;
}
