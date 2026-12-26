import { describe, it, expect, vi } from 'vitest';
import type { RunTrace } from '@devdigest/shared';
import { RunBus } from '../src/platform/sse.js';
import { MockGitClient, MockLLMProvider } from '../src/adapters/mocks.js';
import type { IntentForReview } from '../src/modules/intent/service.js';
import { ReviewRunExecutor } from '../src/modules/reviews/run-executor.js';
import type { ReviewRepository } from '../src/modules/reviews/repository.js';
import type { Container } from '../src/platform/container.js';
import type { AgentRow } from '../src/db/rows.js';

/**
 * SPEC-08 — agents of one launch run in parallel. No DB: the real executor and
 * reviewer-core, with a model that answers only when the test says so and a fake
 * repository that, like the real one, ends a run once.
 */

const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  rateLimit: 100,
   redisUrl: x,`;

const REVIEW = { verdict: 'approve', summary: 'ok', score: 100, findings: [] };

const NO_INTENT: IntentForReview = {
  intent: null,
  specs: [],
  specsRead: [],
  cache: 'none',
  logLines: [],
  error: null,
};

type Args = Parameters<ReviewRunExecutor['executeRuns']>;
const pull = {
  id: 'pr-1',
  repoId: 'repo-1',
  number: 482,
  title: 'Add rate limiting',
  base: 'main',
  headSha: 'head-sha',
  body: null,
} as unknown as Args[1];
const repoRow = { owner: 'acme', name: 'payments-api' } as unknown as Args[2];

/** Every call waits until the test releases or fails it; `model` is the agent's name. */
class WaitingLLM extends MockLLMProvider {
  waiting = new Map<string, { answer: () => void; fail: (err: Error) => void }>();
  maxWaiting = 0;

  constructor() {
    super('openai', { structured: REVIEW });
  }

  override async completeStructured<T>(req: Parameters<MockLLMProvider['completeStructured']>[0]) {
    await new Promise<void>((resolve, reject) => {
      this.waiting.set(req.model, { answer: resolve, fail: reject });
      this.maxWaiting = Math.max(this.maxWaiting, this.waiting.size);
    }).finally(() => this.waiting.delete(req.model));
    return (await super.completeStructured(req)) as Awaited<
      ReturnType<typeof MockLLMProvider.prototype.completeStructured<T>>
    >;
  }

  answer(name: string) {
    this.waiting.get(name)!.answer();
  }
}

interface SetupOptions {
  agents: number;
  git?: MockGitClient;
  parent?: string;
  saveRunTrace?: () => Promise<void>;
  saveReviewedCommit?: () => Promise<void>;
}

function start(opts: SetupOptions) {
  const llm = new WaitingLLM();
  const runBus = new RunBus();
  const git = opts.git ?? new MockGitClient({ diff: DIFF });
  const diff = vi.spyOn(git, 'diff');
  const getForReview = vi.fn(async () => NO_INTENT);
  const container = {
    db: {},
    runBus,
    git,
    llm: async () => llm,
    tokenizer: { count: (text: string) => text.length },
  } as unknown as Container;

  const status = new Map<string, string>();
  const completions: { runId: string; status: string; tokensIn: number; accepted: boolean }[] = [];
  const reviews: string[] = [];
  const saveReviewedCommit = vi.fn(opts.saveReviewedCommit ?? (async () => undefined));
  const repo = {
    saveRunSkills: async () => undefined,
    getPrFiles: async () => [{ path: 'src/config.ts', patch: '@@ -1 +1 @@\n+x' }],
    saveReviewedCommit,
    completeAgentRun: async (
      runId: string,
      row: { status: string; tokensIn: number },
      result?: unknown,
    ) => {
      const accepted = status.get(runId) === 'running';
      completions.push({ runId, status: row.status, tokensIn: row.tokensIn, accepted });
      if (!accepted) return null;
      status.set(runId, row.status);
      if (result) reviews.push(runId);
      return { review: result ? { id: `review-${runId}` } : null, findings: [] };
    },
    saveRunTrace: opts.saveRunTrace ?? (async (_runId: string, _trace: RunTrace) => undefined),
  } as unknown as ReviewRepository;

  const jobs = Array.from({ length: opts.agents }, (_, i) => ({
    runId: `run-${i + 1}`,
    agent: {
      id: `agent-${i + 1}`,
      name: `agent-${i + 1}`,
      provider: 'openai',
      model: `agent-${i + 1}`,
      systemPrompt: 'You are a reviewer.',
      version: 1,
      strategy: 'single-pass',
      ciFailOn: 'critical',
      repoIntel: false,
    } as unknown as AgentRow,
  }));
  for (const { runId } of jobs) {
    status.set(runId, 'running');
    runBus.begin(runId);
  }
  const executor = new ReviewRunExecutor(
    container,
    repo,
    {} as Container['agentsRepo'],
    { promptSkills: async () => [] },
    { getForReview },
  );
  const finished = executor.executeRuns('ws', pull, repoRow, jobs, undefined, opts.parent);
  return { llm, runBus, diff, getForReview, status, completions, reviews, saveReviewedCommit, finished };
}

const waitingNames = (llm: WaitingLLM) => [...llm.waiting.keys()].sort();

/** Answer every call until the launch ends. */
async function answerAll(run: ReturnType<typeof start>) {
  let ended = false;
  void run.finished.finally(() => (ended = true));
  while (!ended) {
    for (const name of waitingNames(run.llm)) run.llm.answer(name);
    await new Promise((r) => setTimeout(r, 0));
  }
}

describe('ReviewRunExecutor — parallel agents (AC-11)', () => {
  it('has all 3 agents in the model call before one answers, with one diff and one intent', async () => {
    const run = start({ agents: 3 });
    await vi.waitFor(() => expect(waitingNames(run.llm)).toEqual(['agent-1', 'agent-2', 'agent-3']));
    expect(run.completions).toEqual([]);
    await answerAll(run);
    expect([...run.status.values()]).toEqual(['done', 'done', 'done']);
    expect(run.diff).toHaveBeenCalledTimes(1);
    expect(run.getForReview).toHaveBeenCalledTimes(1);
  });

  it('never has more than 10 of 12 agents in the model call, and all 12 end', async () => {
    const run = start({ agents: 12 });
    await vi.waitFor(() => expect(run.llm.waiting.size).toBe(10));
    await new Promise((r) => setTimeout(r, 20));
    expect(run.llm.waiting.size).toBe(10);
    await answerAll(run);
    expect(run.llm.maxWaiting).toBe(10);
    expect([...run.status.values()]).toEqual(Array(12).fill('done'));
  });
});

describe('ReviewRunExecutor — one agent does not stop the others (AC-12, AC-22)', () => {
  it('saves the third agent when one fails and one is cancelled during its model call', async () => {
    const run = start({ agents: 3 });
    await vi.waitFor(() => expect(run.llm.waiting.size).toBe(3));

    // What ReviewService.cancelRun does: the signal, then the status in the DB.
    run.runBus.cancel('run-2');
    run.status.set('run-2', 'cancelled');
    run.llm.answer('agent-2');
    run.llm.waiting.get('agent-1')!.fail(new Error('quota'));
    await vi.waitFor(() => expect(run.runBus.isActive('run-1') || run.runBus.isActive('run-2')).toBe(false));
    expect(run.status.get('run-3')).toBe('running');
    run.llm.answer('agent-3');
    await run.finished;

    expect(Object.fromEntries(run.status)).toEqual({
      'run-1': 'failed',
      'run-2': 'cancelled',
      'run-3': 'done',
    });
    expect(run.reviews).toEqual(['run-3']);
  });

  it('drops the late result of a run that ended in the DB without a signal', async () => {
    const run = start({ agents: 1 });
    await vi.waitFor(() => expect(run.llm.waiting.size).toBe(1));
    run.status.set('run-1', 'cancelled');
    run.llm.answer('agent-1');
    await run.finished;
    expect(run.status.get('run-1')).toBe('cancelled');
    expect(run.reviews).toEqual([]);
    expect(run.runBus.buffer('run-1').map((e) => e.msg)).toContain('Run cancelled by user');
    expect(run.runBus.isActive('run-1')).toBe(false);
  });

  it('keeps a finished run done when its trace cannot be saved', async () => {
    const run = start({
      agents: 1,
      saveRunTrace: async () => {
        throw new Error('bad jsonb');
      },
    });
    await vi.waitFor(() => expect(run.llm.waiting.size).toBe(1));
    run.llm.answer('agent-1');
    await run.finished;
    expect(run.completions).toEqual([
      { runId: 'run-1', status: 'done', tokensIn: 100, accepted: true },
    ]);
    expect(run.runBus.buffer('run-1').map((e) => e.msg)).toContain(
      'Failed to save the run trace: bad jsonb',
    );
    expect(run.runBus.isActive('run-1')).toBe(false);
  });
});

describe('ReviewRunExecutor — the reviewed commit (AC-33)', () => {
  async function savedCommits(opts: Partial<SetupOptions>) {
    const run = start({ agents: 1, ...opts });
    await answerAll(run);
    expect(run.status.get('run-1')).toBe('done');
    return run.saveReviewedCommit.mock.calls;
  }

  it('saves the head of a diff that came from git', async () => {
    expect(await savedCommits({ parent: 'parent-1' })).toEqual([['ws', 'parent-1', 'head-sha']]);
  });

  it('saves nothing without a parent', async () => {
    expect(await savedCommits({})).toEqual([]);
  });

  it('saves nothing when git throws or gives an empty diff', async () => {
    const broken = new MockGitClient();
    broken.diff = async () => {
      throw new Error('no clone');
    };
    expect(await savedCommits({ parent: 'parent-1', git: broken })).toEqual([]);
    expect(await savedCommits({ parent: 'parent-1', git: new MockGitClient({ diff: '' }) })).toEqual([]);
  });

  it('does not fail the run when the commit cannot be saved', async () => {
    const saveReviewedCommit = async () => {
      throw new Error('db down');
    };
    expect(await savedCommits({ parent: 'parent-1', saveReviewedCommit })).toHaveLength(1);
  });
});
