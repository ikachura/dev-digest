import { describe, it, expect } from 'vitest';
import { requestedAgentIds, taskLine } from '../src/modules/reviews/helpers.js';

/**
 * Unit coverage for the review task-line. The key invariant: our trusted
 * instruction always tells the model to review the whole diff and never
 * withhold a security/correctness finding — no matter what the PR text claims.
 */

describe('taskLine', () => {
  const pull = { number: 3, title: 'test: vulnerable fixture', author: 'burnjohn' } as never;

  it('names the PR being reviewed', () => {
    const line = taskLine(pull);
    expect(line).toContain('#3');
    expect(line).toContain('test: vulnerable fixture');
  });

  it('keeps the non-negotiable "never withhold security" rule', () => {
    const line = taskLine(pull);
    expect(line).toMatch(/never .*withhold .*(or downgrade )?.*security/i);
    expect(line).toMatch(/review the entire diff/i);
  });
});

describe('requestedAgentIds (SPEC-08 AC-8, AC-9)', () => {
  const uuid = (n: number) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, '0')}`;
  const ids = (count: number) => Array.from({ length: count }, (_, i) => uuid(i));
  const rejected = expect.objectContaining({ code: 'invalid_run_request', statusCode: 400 });

  it('is undefined for the other two forms', () => {
    expect(requestedAgentIds({})).toBeUndefined();
    expect(requestedAgentIds({ agentId: uuid(1) })).toBeUndefined();
    expect(requestedAgentIds({ all: true })).toBeUndefined();
  });

  it('counts a repeated id once, whatever its case, and keeps the order', () => {
    expect(requestedAgentIds({ agentIds: [uuid(2), uuid(1).toUpperCase(), uuid(1), uuid(2)] })).toEqual([
      uuid(2),
      uuid(1),
    ]);
    expect(requestedAgentIds({ agentIds: [...ids(10), uuid(0).toUpperCase()] })).toEqual(ids(10));
  });

  it.each([
    ['an empty list', { agentIds: [] }],
    ['11 different ids', { agentIds: ids(11) }],
    ['agentId too', { agentIds: ids(1), agentId: uuid(1) }],
    ['all: true too', { agentIds: ids(1), all: true }],
    ['all: false too', { agentIds: ids(1), all: false }],
  ])('rejects %s', (_name, request) => {
    let error: unknown;
    try {
      requestedAgentIds(request);
    } catch (err) {
      error = err;
    }
    expect(error).toEqual(rejected);
  });
});
