import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import type { EvalCaseSnapshot, EvalExpectation } from '@devdigest/shared';
import {
  scoreRun,
  scoreTrial,
  type KeptFinding,
  type ScoredTrial,
} from '../src/modules/evals/scoring.domain.js';

const FILE = 'src/a.ts';

const mustFind = (start_line: number, end_line: number, file = FILE): EvalExpectation => ({
  type: 'must_find',
  file,
  start_line,
  end_line,
});
const mustNotFlag = (start_line: number, end_line: number, file = FILE): EvalExpectation => ({
  type: 'must_not_flag',
  file,
  start_line,
  end_line,
});
const finding = (start_line: number, end_line = start_line, file = FILE): KeptFinding => ({
  file,
  start_line,
  end_line,
});

const evalCase = (case_id: string, expected_output: EvalExpectation[]): EvalCaseSnapshot => ({
  case_id,
  content_key: `key-${case_id}`,
  name: `Case ${case_id}`,
  input_diff: '',
  input_meta: { title: null, description: null },
  expected_output,
});

const done = (
  case_id: string,
  trial: number,
  findings: KeptFinding[],
  droppedCount = 0,
): ScoredTrial => ({
  case_id,
  trial,
  status: 'done',
  findings,
  dropped: Array.from({ length: droppedCount }, () => ({})),
});
const failed = (case_id: string, trial: number): ScoredTrial => ({
  ...done(case_id, trial, []),
  status: 'failed',
});

describe('scoreTrial', () => {
  it('matches by the same path and at least one shared line', () => {
    const touches = (f: KeptFinding) => scoreTrial([mustFind(10, 12)], [f]).matches[0];

    // the last line of the finding is the first line of the range
    expect(touches(finding(8, 10))).toBe('correct');
    // the first line of the finding is the last line of the range
    expect(touches(finding(12, 20))).toBe('correct');
    // the line before the range is not a match
    expect(touches(finding(8, 9))).toBe('unlabelled');
    // the line after the range is not a match
    expect(touches(finding(13))).toBe('unlabelled');
    // the same lines of another file are not a match
    expect(touches(finding(10, 12, 'src/b.ts'))).toBe('unlabelled');
    // paths are compared character by character
    expect(touches(finding(10, 12, 'src/A.ts'))).toBe('unlabelled');
  });

  it('reads the reversed lines of a finding as the same range', () => {
    // 12 to 5 covers line 10
    expect(scoreTrial([mustFind(10, 10)], [finding(12, 5)]).matches).toEqual(['correct']);
    // 12 to 11 does not
    expect(scoreTrial([mustFind(10, 10)], [finding(12, 11)]).matches).toEqual(['unlabelled']);
  });

  it('names every expectation and every finding, in their order', () => {
    const result = scoreTrial(
      [mustFind(1, 2), mustFind(5, 6), mustNotFlag(10, 11), mustNotFlag(20, 21)],
      [finding(20), finding(1), finding(99)],
    );
    // each expectation gets the word for its own type
    expect(result.expectations).toEqual(['found', 'missed', 'not_flagged', 'flagged']);
    // each finding is judged by what it touches
    expect(result.matches).toEqual(['wrong', 'correct', 'unlabelled']);
  });

  it('a finding on both kinds: found for recall, wrong for precision, the trial fails', () => {
    const result = scoreTrial([mustFind(1, 5), mustNotFlag(6, 8)], [finding(4, 7)]);
    // both expectations are touched
    expect(result.expectations).toEqual(['found', 'flagged']);
    // the wrong range wins over the right one
    expect(result.matches).toEqual(['wrong']);
    // a flagged must_not_flag fails the trial although nothing is missed
    expect(result.passed).toBe(false);
  });

  it('passes when everything is found and nothing forbidden is flagged', () => {
    const expectations = [mustFind(1, 2), mustFind(5, 6), mustNotFlag(10, 11)];
    // an unlabelled finding does not fail a trial with expectations
    expect(scoreTrial(expectations, [finding(1), finding(5), finding(99)]).passed).toBe(true);
    // one missed must_find is enough to fail
    expect(scoreTrial(expectations, [finding(1)]).passed).toBe(false);
    // only must_not_flag expectations and no findings is a pass
    expect(scoreTrial([mustNotFlag(10, 11)], []).passed).toBe(true);
  });

  it('with an empty list any kept finding is wrong', () => {
    // no findings, as expected
    expect(scoreTrial([], []).passed).toBe(true);
    // one finding fails the trial
    expect(scoreTrial([], [finding(1)]).passed).toBe(false);
  });
});

describe('scoreRun: metrics', () => {
  it('recall counts an expectation once and is a sum over all finished trials', () => {
    const score = scoreRun(
      [evalCase('a', [mustFind(1, 5)]), evalCase('b', [mustFind(1, 1), mustFind(9, 9), mustFind(20, 20)])],
      1,
      [done('a', 1, [finding(1), finding(2), finding(3)]), done('b', 1, [finding(9)])],
    );
    // 2 of 4 expectations; the average of the cases would be 2/3
    expect(score.recall).toBe(2 / 4);
  });

  it('precision: several findings on one range are each correct, unlabelled and mixed ones are not', () => {
    const cases = [evalCase('a', [mustFind(1, 5), mustNotFlag(6, 8)])];
    const precision = (...findings: KeptFinding[]) => scoreRun(cases, 1, [done('a', 1, findings)]).precision;

    // two findings on one range count twice
    expect(precision(finding(1), finding(2))).toBe(1);
    // an unlabelled finding lowers precision
    expect(precision(finding(1), finding(2), finding(99))).toBe(2 / 3);
    // a finding that touches both kinds is not correct
    expect(precision(finding(1), finding(5, 6))).toBe(1 / 2);
  });

  it('grounding is kept / (kept + dropped); dropped citations change nothing else', () => {
    const cases = [evalCase('a', [mustFind(1, 1)])];
    const score = scoreRun(cases, 1, [done('a', 1, [finding(1), finding(99)], 3)]);
    // 2 kept, 3 dropped
    expect(score.citation_accuracy).toBe(2 / 5);
    // the dropped ones are not in the divisor of precision
    expect(score.precision).toBe(1 / 2);
    // and not in recall
    expect(score.recall).toBe(1);
    // and do not fail the case
    expect(score.traces_passed).toBe(1);
    // only dropped citations: 0%, because the divisor is not 0
    expect(scoreRun(cases, 1, [done('a', 1, [], 2)]).citation_accuracy).toBe(0);
  });

  it('has no value when the divisor is 0', () => {
    const silent = scoreRun([evalCase('a', [mustFind(1, 1)])], 1, [done('a', 1, [])]);
    // the agent found nothing: recall is a real 0, the other two have no value
    expect(silent).toMatchObject({ recall: 0, precision: null, citation_accuracy: null });

    const noMustFind = scoreRun([evalCase('a', [mustNotFlag(1, 1)])], 1, [done('a', 1, [finding(1)])]);
    // no must_find in the set: recall has no value, precision is a real 0
    expect(noMustFind).toMatchObject({ recall: null, precision: 0, citation_accuracy: 1 });

    // no finished trial: nothing has a value
    expect(scoreRun([evalCase('a', [mustFind(1, 1)])], 1, [failed('a', 1)])).toMatchObject({
      recall: null,
      precision: null,
      citation_accuracy: null,
    });
  });
});

describe('scoreRun: cases', () => {
  const cases = [
    evalCase('all', [mustFind(1, 1)]),
    evalCase('two', [mustFind(1, 1)]),
    evalCase('broken', [mustFind(1, 1)]),
    evalCase('unstarted', [mustFind(1, 1)]),
    evalCase('empty', []),
  ];
  const hit = [finding(1)];
  const results = [
    ...[1, 2, 3].map((n) => done('all', n, hit)),
    done('two', 1, hit),
    done('two', 2, []),
    done('two', 3, hit),
    done('broken', 1, hit),
    done('broken', 2, hit),
    failed('broken', 3),
    done('unstarted', 1, []),
    { ...done('unstarted', 2, []), status: 'waiting' as const },
    ...[1, 2, 3].map((n) => done('empty', n, [])),
  ];

  it('a case passes only when all its trials finished and passed', () => {
    const score = scoreRun(cases, 3, results);
    // a failed, waiting or absent trial makes the case incomplete, also next to a wrong one
    expect(score.cases.map((c) => [c.case_id, c.state, c.passed_trials])).toEqual([
      ['all', 'passed', 3],
      ['two', 'failed', 2],
      ['broken', 'incomplete', 2],
      ['unstarted', 'incomplete', 0],
      ['empty', 'passed', 3],
    ]);
    // passed cases out of all cases, incomplete ones included
    expect([score.traces_passed, score.traces_total]).toEqual([2, 5]);
    // name and content key come from the snapshot
    expect(score.cases[0]).toMatchObject({ name: 'Case all', content_key: 'key-all' });
  });

  it('failed and waiting trials change no metric', () => {
    const finishedOnly = results.filter((r) => r.status === 'done');
    const metrics = ({ recall, precision, citation_accuracy, spread }: ReturnType<typeof scoreRun>) => ({
      recall,
      precision,
      citation_accuracy,
      spread,
    });
    // findings and dropped citations left on an unfinished trial are not counted
    const dirty = results.map((r) =>
      r.status === 'done' ? r : { ...r, findings: [finding(99)], dropped: [{}] },
    );
    // the same numbers with and without the unfinished trials
    expect(metrics(scoreRun(cases, 3, dirty))).toEqual(metrics(scoreRun(cases, 3, finishedOnly)));
  });

  it('ignores results of a case or trial that is not in the run', () => {
    const one = [evalCase('a', [mustFind(1, 1)])];
    const expected = scoreRun(one, 1, [done('a', 1, hit)]);
    // a foreign case and a second trial of a run with 1 trial
    expect(scoreRun(one, 1, [done('a', 1, hit), done('x', 1, []), done('a', 2, [])])).toEqual(expected);
  });
});

describe('scoreRun: spread over the trial rounds', () => {
  const cases = [
    evalCase('a', [mustFind(1, 1), mustFind(2, 2)]),
    evalCase('b', [mustFind(1, 1), mustFind(2, 2)]),
  ];

  it('round n is trial n of all cases', () => {
    const score = scoreRun(cases, 3, [
      done('a', 1, [finding(1), finding(2)]),
      done('b', 1, [finding(1), finding(2)]),
      done('a', 2, [finding(1)], 1),
      done('b', 2, []),
      done('a', 3, [finding(1), finding(2)]),
      done('b', 3, [finding(99)]),
    ]);
    // the value over all trials: 7 of 12
    expect(score.recall).toBe(7 / 12);
    // recall of the rounds: 4/4, 1/4, 2/4; precision: 4/4, 1/1, 2/3; grounding: 1, 1/2, 1
    expect(score.spread).toEqual({
      recall: [1 / 4, 1],
      precision: [2 / 3, 1],
      citation_accuracy: [1 / 2, 1],
    });
  });

  it('leaves out a round without a value', () => {
    const score = scoreRun(cases, 3, [
      done('a', 1, [finding(1)]),
      done('b', 1, []),
      done('a', 2, []),
      done('b', 2, []),
      failed('a', 3),
      failed('b', 3),
    ]);
    // round 2 has no findings, round 3 did not finish: precision has one round, recall two
    expect(score.spread).toEqual({
      recall: [0, 1 / 4],
      precision: [1, 1],
      citation_accuracy: [1, 1],
    });
    // no round has a value
    expect(scoreRun(cases, 3, [failed('a', 1)]).spread).toEqual({
      recall: null,
      precision: null,
      citation_accuracy: null,
    });
  });

  it('is null for a run with 1 trial', () => {
    // one round has no spread
    expect(scoreRun(cases, 1, [done('a', 1, [finding(1)])]).spread).toBeNull();
  });
});

describe('scoring is code only (AC-36)', () => {
  it('gives the same result for the same input, in any order of the results', () => {
    const cases = [evalCase('a', [mustFind(1, 1)]), evalCase('b', [])];
    const results = [done('a', 1, [finding(1)]), done('b', 1, [finding(3)], 1), done('a', 2, []), failed('b', 2)];
    const before = structuredClone({ cases, results });
    const first = scoreRun(cases, 2, results);
    // twice the same
    expect(scoreRun(cases, 2, results)).toEqual(first);
    // the order in which the trials ended does not matter
    expect(scoreRun(cases, 2, [...results].reverse())).toEqual(first);
    // the input is not changed
    expect({ cases, results }).toEqual(before);
  });

  it('imports nothing at run time', () => {
    const source = readFileSync(new URL('../src/modules/evals/scoring.domain.ts', import.meta.url), 'utf8');
    const js = ts.transpile(source, {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      verbatimModuleSyntax: true,
      removeComments: true,
    });
    // no database, model or any other module can be reached from it
    expect(js).not.toMatch(/\bimport\b|\brequire\b|\bfrom\s*['"]/);
  });
});
