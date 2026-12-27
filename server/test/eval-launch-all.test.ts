import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Agent } from '@devdigest/shared';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import type { Container } from '../src/platform/container.js';
import { NotFoundError } from '../src/platform/errors.js';
import { AgentsService } from '../src/modules/agents/service.js';
import { EvalRunsRepository } from '../src/modules/evals/repository/runs.repo.js';
import { EvalRunsService } from '../src/modules/evals/runs.service.js';

/** SPEC-11 AC-34 — "Run all agents" when one agent fails. The database is replaced at its repository. */

const agent = (id: string, enabled = true) => ({ id, name: `Name ${id}`, enabled }) as Agent;
const ref = (id: string) => ({ id, name: `Name ${id}` });

/** What the launch of an agent does; without an entry it starts. */
let failures: Record<string, Error>;
const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };

beforeEach(() => {
  failures = {};
  vi.spyOn(EvalRunsRepository.prototype, 'failAllRunning').mockResolvedValue(0);
  vi.spyOn(EvalRunsRepository.prototype, 'endRun').mockResolvedValue();
  vi.spyOn(EvalRunsRepository.prototype, 'launch').mockImplementation(async (_ws, id) => {
    if (failures[id]) throw failures[id];
    const config = { provider: 'openai', model: 'm', strategy: 'auto', system_prompt: '', skills: [] };
    return { runId: `run-${id}`, config, cases: [], trials: 1, llm: new MockLLMProvider() } as never;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  log.error.mockReset();
});

const launchAll = (...agents: Agent[]) => {
  vi.spyOn(AgentsService.prototype, 'list').mockResolvedValue(agents);
  return new EvalRunsService({ db: {} } as Container, log).launchAll('ws', 3);
};

describe('launchAll', () => {
  it('goes on after an unexpected error and logs it without the query', async () => {
    failures.b = new Error('Failed query … SECRET PROMPT', { cause: { code: '57P01' } });
    // the user learns about the paid runs that have started
    expect(await launchAll(agent('a'), agent('b'), agent('c'), agent('off', false))).toEqual({
      started: [
        { agent: ref('a'), run_id: 'run-a' },
        { agent: ref('c'), run_id: 'run-c' },
      ],
      skipped: [],
    });
    // enough to find the agent and the cause
    expect(log.error.mock.calls).toEqual([
      [{ agentId: 'b', err: 'Database error 57P01' }, expect.any(String)],
    ]);
  });

  it('leaves out an agent that was deleted meanwhile', async () => {
    failures.a = new NotFoundError('Agent not found');
    // there is no agent to name
    expect(await launchAll(agent('a'), agent('b'))).toEqual({
      started: [{ agent: ref('b'), run_id: 'run-b' }],
      skipped: [],
    });
    // and nothing went wrong
    expect(log.error).not.toHaveBeenCalled();
  });

  it('fails when nothing started because of an unexpected error', async () => {
    failures.a = new NotFoundError('Agent not found');
    failures.b = new Error('no connection');
    // an empty answer would look like "no agents"
    await expect(launchAll(agent('a'), agent('b'))).rejects.toThrow('no connection');
  });

  it('gives an empty answer when all agents are gone', async () => {
    failures.a = new NotFoundError('Agent not found');
    // that is no error
    expect(await launchAll(agent('a'))).toEqual({ started: [], skipped: [] });
  });
});

describe('makeCurrent', () => {
  it('does not put the prompt into the error when the database fails', async () => {
    const config = { provider: 'openai', model: 'm', strategy: 'auto', system_prompt: 'SECRET PROMPT', skills: [] };
    vi.spyOn(EvalRunsRepository.prototype, 'get').mockResolvedValue({ id: 'r', agentId: 'a', config } as never);
    vi.spyOn(AgentsService.prototype, 'update').mockRejectedValue(
      new Error('Failed query … SECRET PROMPT', { cause: { code: '57P01' } }),
    );
    const current = new EvalRunsService({ db: {} } as Container, log).makeCurrent('ws', 'r');
    // the error handler of the app writes this message to the log
    await expect(current).rejects.toThrow(/^Database error 57P01$/);
  });
});
