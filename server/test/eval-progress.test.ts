import { describe, it, expect } from 'vitest';
import { outcomeOf, stopReason, type EndedTrial } from '../src/modules/evals/progress.domain.js';
import { isUniqueViolation, withoutValues } from '../src/modules/evals/repository/db-error.js';

const ok = (costUsd: number | null = 0): EndedTrial => ({ ok: true, costUsd });
const failed = (costUsd: number | null = null): EndedTrial => ({ ok: false, costUsd });

describe('stopReason: cost (AC-29)', () => {
  it('stops at $1, not below it', () => {
    // 99 cents
    expect(stopReason([ok(0.5), ok(0.49)], true)).toBeNull();
    // exactly the limit
    expect(stopReason([ok(0.5), ok(0.5)], true)).toBe('cost_limit');
  });

  it('is not misled by the rounding of cents', () => {
    // ten times 0.1 is 0.9999999999999999 in JavaScript
    expect(stopReason(Array(10).fill(ok(0.1)), true)).toBe('cost_limit');
  });

  it('counts the cost of failed trials and leaves out unknown costs', () => {
    // a failed trial was paid as well
    expect(stopReason([failed(0.6), ok(0.6)], true)).toBe('cost_limit');
    // nothing is known, so nothing is assumed
    expect(stopReason([ok(null), ok(null), ok(0.9)], true)).toBeNull();
  });

  it('stops nothing when every trial has started', () => {
    // the limit was reached with the last trial
    expect(stopReason([ok(5)], false)).toBeNull();
  });
});

describe('stopReason: failures (AC-30)', () => {
  it('stops after 3 failures in a row, not after 2', () => {
    // one more may still succeed
    expect(stopReason([failed(), failed()], true)).toBeNull();
    // the third in a row
    expect(stopReason([ok(), failed(), failed(), failed()], true)).toBe('failures_in_a_row');
  });

  it('starts to count again after a success', () => {
    // four failures, but never three one after another
    expect(stopReason([failed(), failed(), ok(), failed(), failed()], true)).toBeNull();
  });

  it('stays stopped when a trial that was already running succeeds later', () => {
    // the stop is not taken back
    expect(stopReason([failed(), failed(), failed(), ok()], true)).toBe('failures_in_a_row');
  });

  it('names the limit that was reached first', () => {
    // the money first
    expect(stopReason([ok(1), failed(), failed(), failed()], true)).toBe('cost_limit');
    // the failures first
    expect(stopReason([failed(), failed(), failed(), ok(1)], true)).toBe('failures_in_a_row');
  });
});

describe('outcomeOf (AC-31)', () => {
  const run = { total: 3, finished: 3, ended: [ok(), ok(), ok()], trialsLeft: false, broken: false };

  it('is done when all trials finished, also over the cost limit', () => {
    // nothing was left out
    expect(outcomeOf(run)).toEqual({ status: 'done', reason: null });
    // the last trial reached the limit
    expect(outcomeOf({ ...run, ended: [ok(), ok(), ok(2)] })).toEqual({ status: 'done', reason: null });
  });

  it.each([
    [1, [ok(2)], true, 'partial', 'cost_limit'],
    [0, [failed(2)], true, 'failed', 'cost_limit'],
    [2, [ok(), failed(), ok()], false, 'partial', 'trials_failed'],
    [0, [failed(), failed()], false, 'failed', 'trials_failed'],
    [1, [ok(), failed(), failed(), failed()], true, 'partial', 'failures_in_a_row'],
    [0, [failed(), failed(), failed()], false, 'failed', 'failures_in_a_row'],
  ] as const)('%i finished of %j, left: %s → %s, %s', (finished, ended, trialsLeft, status, reason) => {
    // at least one finished trial makes it partial, and the reason says why some are missing
    expect(outcomeOf({ total: 5, finished, ended, trialsLeft, broken: false })).toEqual({ status, reason });
  });

  it('names an internal error before any other reason', () => {
    // the failures are not what ended this run
    expect(
      outcomeOf({ total: 9, finished: 1, ended: Array(3).fill(failed()), trialsLeft: true, broken: true }),
    ).toEqual({ status: 'partial', reason: 'internal_error' });
  });
});

describe('database errors', () => {
  const driverError = Object.assign(new Error('duplicate key'), {
    code: '23505',
    constraint_name: 'eval_runs_agent_running_uq',
  });
  const wrapped = new Error('Failed query: insert … params: SECRET PROMPT', { cause: driverError });

  it.each([
    ['the driver error itself', driverError],
    ['the driver error in `cause`', wrapped],
  ])('recognises a unique violation as %s', (_name, err) => {
    // both versions of drizzle, here and in CI
    expect(isUniqueViolation(err, 'eval_runs_agent_running_uq')).toBe(true);
    // another index means another problem
    expect(isUniqueViolation(err, 'eval_cases_finding_uq')).toBe(false);
  });

  it.each([null, undefined, 'text', new Error('x'), { code: '23503', constraint_name: 'i' }])(
    'does not take %j for one',
    (err) => {
      // nothing else is answered with 409
      expect(isUniqueViolation(err, 'i')).toBe(false);
    },
  );

  it('keeps the code of an error and leaves out the values of the query', () => {
    // a prompt in the message must not reach the log
    expect(withoutValues(wrapped).message).toBe('Database error 23505');
    // our own errors have no query in them
    expect(withoutValues(new Error('own')).message).toBe('own');
  });
});
