import { describe, it, expect, vi, afterEach } from 'vitest';
import type { RunTrace } from '@devdigest/shared';
import { RunBus } from '../src/platform/sse.js';
import { MockGitClient, MockLLMProvider } from '../src/adapters/mocks.js';
import { AgentsService } from '../src/modules/agents/service.js';
import { AgentsRepository } from '../src/modules/agents/repository.js';
import { ReviewRunExecutor, type IntentProvider } from '../src/modules/reviews/run-executor.js';
import type { IntentForReview } from '../src/modules/intent/service.js';
import type { Container } from '../src/platform/container.js';
import type { ReviewRepository } from '../src/modules/reviews/repository.js';
import type { AgentRow } from '../src/db/rows.js';

/**
 * M3 U9 — run pre-work derives the PR intent once and feeds it into the prompt
 * (`## PR intent (derived)` + resolved specs in `## Project context`) and the
 * trace (`prompt_assembly.intent`, `specs_read`). A failed intent never fails
 * the run. No DB: real executor + reviewer-core with a mock LLM.
 */

const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  rateLimit: 100,
   redisUrl: x,`;

const REVIEW = { verdict: 'approve', summary: 'ok', score: 100, findings: [] };

const agent = {
  id: 'agent-1',
  name: 'Sec',
  provider: 'openai',
  model: 'gpt-4.1',
  systemPrompt: 'You are a reviewer.',
  version: 1,
  strategy: 'single-pass',
  ciFailOn: 'CRITICAL',
  repoIntel: false,
} as unknown as AgentRow;

const pull = {
  id: 'pr-1',
  repoId: 'repo-1',
  number: 482,
  title: 'Add rate limiting',
  base: 'main',
  headSha: 'abc',
  body: null,
} as unknown as Parameters<ReviewRunExecutor['executeRuns']>[1];

const repoRow = { owner: 'acme', name: 'payments-api' } as unknown as Parameters<
  ReviewRunExecutor['executeRuns']
>[2];

const SPEC = 'Source: repo_doc specs/rate-limit.md (github)\nLimit every endpoint to 100 req/min.';

const DERIVED: IntentForReview = {
  intent: {
    pr_id: 'pr-1',
    intent: 'Add per-endpoint rate limiting to the payments API.',
    in_scope: ['rate limit config'],
    out_of_scope: ['billing'],
    basis: 'stated',
    confidence: 'high',
  },
  specs: [SPEC],
  specsRead: ['specs/rate-limit.md'],
  cache: 'hit',
  logLines: ['sources: 1 used', 'cached (generated 2026-12-10T00:00:00.000Z)', 'stated · high'],
  error: null,
};

const UNAVAILABLE: IntentForReview = {
  intent: null,
  specs: [],
  specsRead: [],
  cache: 'miss',
  logLines: ['intent unavailable — no model key; continuing without it'],
  error: { code: 'no_model_key', message: 'no model key' },
};

async function run(intent?: IntentProvider) {
  vi.spyOn(AgentsRepository.prototype, 'linkedSkills').mockResolvedValue([]);
  const llm = new MockLLMProvider('openai', { structured: REVIEW });
  const runBus = new RunBus();
  const container = {
    db: {},
    runBus,
    git: new MockGitClient({ diff: DIFF }),
    llm: async () => llm,
    tokenizer: { count: (text: string) => text.length },
  } as unknown as Container;
  const traces: RunTrace[] = [];
  const completed: { status: string }[] = [];
  const repo = {
    insertReview: async () => ({ id: 'review-1' }),
    insertFindings: async () => [],
    markReviewed: async () => undefined,
    saveRunSkills: async () => undefined,
    completeAgentRun: async (_runId: string, row: { status: string }) => {
      completed.push(row);
    },
    saveRunTrace: async (_runId: string, trace: RunTrace) => {
      traces.push(trace);
    },
  } as unknown as ReviewRepository;
  const executor = new ReviewRunExecutor(
    container,
    repo,
    {} as Container['agentsRepo'],
    new AgentsService(container),
    intent,
  );
  await executor.executeRuns('ws', pull, repoRow, [{ agent, runId: 'run-1' }]);
  const call = llm.calls.find((c) => c.method === 'completeStructured');
  const user = (call?.req as { messages: { content: string }[] }).messages[1]!.content;
  const log = traces[0]!.log.map((l) => l.msg);
  return { user, trace: traces[0]!, completed, log };
}

describe('ReviewRunExecutor — intent pre-work', () => {
  afterEach(() => vi.restoreAllMocks());

  it('feeds the derived intent + specs into the prompt and the trace', async () => {
    const getForReview = vi.fn<IntentProvider['getForReview']>(async () => DERIVED);
    const { user, trace, completed, log } = await run({ getForReview });

    expect(getForReview).toHaveBeenCalledTimes(1);
    expect(getForReview.mock.calls[0]?.[0]).toBe('ws');
    expect(getForReview.mock.calls[0]?.[1]).toBe('pr-1');

    expect(user).toContain('## PR intent (derived)');
    expect(user).toContain('Add per-endpoint rate limiting to the payments API.');
    expect(user).toContain('## Project context');
    expect(user).toContain('Limit every endpoint to 100 req/min.');

    expect(trace.prompt_assembly.intent).toContain('Add per-endpoint rate limiting');
    expect(trace.prompt_assembly.specs).toContain('Limit every endpoint to 100 req/min.');
    expect(trace.specs_read).toEqual(['specs/rate-limit.md']);
    expect(trace.context_documents).toEqual({
      read: [{ ref: 'specs/rate-limit.md', tokens: SPEC.length, cut: false }],
      skipped: [],
    });

    expect(log).toContain('Deriving PR intent…');
    expect(log.some((m) => /^Deriving PR intent done \(\d+ms\)$/.test(m))).toBe(true);
    expect(log).toContain('stated · high');
    expect(completed.at(-1)?.status).toBe('done');
  });

  it('continues without an intent section when the intent is unavailable', async () => {
    const { user, trace, completed, log } = await run({ getForReview: async () => UNAVAILABLE });

    expect(user).not.toContain('## PR intent (derived)');
    expect(user).not.toContain('## Project context');
    expect(trace.prompt_assembly.intent ?? null).toBeNull();
    expect(trace.specs_read).toEqual([]);
    expect(log.some((m) => m.startsWith('intent unavailable'))).toBe(true);
    expect(completed.at(-1)?.status).toBe('done');
  });

  it('downgrades an unexpected throw to an info line and still completes', async () => {
    const { user, completed, log, trace } = await run({
      getForReview: async () => {
        throw new Error('boom');
      },
    });

    expect(user).not.toContain('## PR intent (derived)');
    expect(log).toContain('intent unavailable — boom; continuing without it');
    expect(trace.log.find((l) => l.msg.startsWith('intent unavailable'))?.kind).toBe('info');
    expect(completed.at(-1)?.status).toBe('done');
  });

  it('runs no intent step and keeps the prompt unchanged without a provider', async () => {
    const none = await run();
    vi.restoreAllMocks();
    const unavailable = await run({ getForReview: async () => UNAVAILABLE });

    expect(none.log.some((m) => m.startsWith('Deriving PR intent'))).toBe(false);
    expect(unavailable.user).toBe(none.user);
  });
});
