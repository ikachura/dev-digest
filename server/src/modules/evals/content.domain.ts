import { createHash } from 'node:crypto';
import type { EvalCaseSnapshot } from '@devdigest/shared';

/** The part of a case that a run sends and scores. */
export type EvalContent = Pick<EvalCaseSnapshot, 'input_diff' | 'input_meta' | 'expected_output'>;

const sha256 = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

/**
 * Key of the content of a case (SPEC-11, Terms): the diff, PR title, PR description, and the
 * type, file and lines of the expectations in any order. Name, notes and labels are left out.
 */
export function contentKeyOf(content: EvalContent): string {
  const expectations = content.expected_output
    .map((e) => JSON.stringify([e.type, e.file, e.start_line, e.end_line]))
    .sort();
  const { title, description } = content.input_meta;
  // A missing text and an empty one are the same input.
  return sha256([content.input_diff, title ?? '', description ?? '', expectations]);
}

/** Key of a case set: the same for the same contents in any order (AC-28). */
export function datasetKeyOf(contentKeys: readonly string[]): string {
  return sha256([...contentKeys].sort());
}
