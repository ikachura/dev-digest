import { describe, it, expect } from 'vitest';
import type { EvalCaseSnapshot, EvalExpectation } from '@devdigest/shared';
import { contentKeyOf, datasetKeyOf } from '../src/modules/evals/content.domain.js';

const first: EvalExpectation = {
  type: 'must_find',
  file: 'src/a.ts',
  start_line: 10,
  end_line: 12,
  severity: 'CRITICAL',
  category: 'bug',
  title: 'Lost write',
};
const second: EvalExpectation = { type: 'must_not_flag', file: 'src/b.ts', start_line: 9, end_line: 9 };

const base = {
  name: 'A case',
  notes: 'from PR 12',
  input_diff: 'diff',
  input_meta: { title: 'Add a cache', description: 'Faster reads' } as EvalCaseSnapshot['input_meta'],
  expected_output: [first, second],
};
type Content = typeof base;
const key = (patch: Partial<Content> = {}) => contentKeyOf({ ...base, ...patch });

describe('contentKeyOf', () => {
  it('is a SHA-256 in hex', () => {
    // stored as text and compared between runs
    expect(key()).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each([
    ['another order of expectations', { expected_output: [second, first] }],
    ['another name', { name: 'Renamed' }],
    ['other notes', { notes: '' }],
    [
      'other labels',
      { expected_output: [{ ...first, severity: 'WARNING', category: undefined, title: 'x' }, second] },
    ],
  ] satisfies [string, Partial<Content>][])('stays the same for %s', (_name, patch) => {
    // not a part of the content, so the dataset version stays
    expect(key(patch)).toBe(key());
  });

  it.each([
    ['diff', { input_diff: 'diff ' }],
    ['PR title', { input_meta: { ...base.input_meta, title: 'Add caches' } }],
    ['PR description', { input_meta: { ...base.input_meta, description: null } }],
    ['border of title and description', { input_meta: { title: 'Add a', description: ' cacheFaster reads' } }],
    ['type', { expected_output: [{ ...first, type: 'must_not_flag' }, second] }],
    ['file', { expected_output: [{ ...first, file: 'src/A.ts' }, second] }],
    ['first line', { expected_output: [{ ...first, start_line: 11 }, second] }],
    ['last line', { expected_output: [{ ...first, end_line: 13 }, second] }],
    ['number of expectations', { expected_output: [first] }],
  ] satisfies [string, Partial<Content>][])('changes with the %s', (_name, patch) => {
    // the model gets another input, or the answer is scored differently
    expect(key(patch)).not.toBe(key());
  });

  it('treats a missing and an empty text as the same input', () => {
    // the form gives an empty text where the database has null
    expect(key({ input_meta: { title: '', description: '' } })).toBe(
      key({ input_meta: { title: null, description: null } }),
    );
  });
});

describe('datasetKeyOf', () => {
  it('does not depend on the order of the cases and keeps the input as it is', () => {
    const keys = ['b', 'a', 'c'];
    // the same set in another order
    expect(datasetKeyOf(keys)).toBe(datasetKeyOf(['c', 'b', 'a']));
    // the caller's list is not sorted in place
    expect(keys).toEqual(['b', 'a', 'c']);
  });

  it('changes when a case is added, removed or doubled', () => {
    const all = [['a', 'b'], ['a'], ['a', 'b', 'c'], ['a', 'b', 'b'], []].map(datasetKeyOf);
    // five different sets
    expect(new Set(all).size).toBe(5);
  });
});
