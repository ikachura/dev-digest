import { describe, it, expect, vi, afterEach } from 'vitest';
import { RunTrace, type ContextSkipReason } from '@devdigest/shared';
import { RunBus } from '../src/platform/sse.js';
import { MockGitClient, MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import { IntentRepository, type PullForIntent } from '../src/modules/intent/repository.js';
import { IntentService, type IntentForReview } from '../src/modules/intent/service.js';
import { describeSelection } from '../src/modules/project-context/selection.domain.js';
import type { ReviewDocument, ReviewDocuments } from '../src/modules/project-context/types.js';
import {
  ReviewRunExecutor,
  type IntentProvider,
  type ProjectDocumentsProvider,
} from '../src/modules/reviews/run-executor.js';
import type { Container } from '../src/platform/container.js';
import type { ReviewRepository } from '../src/modules/reviews/repository.js';
import type { AgentRow } from '../src/db/rows.js';

/**
 * SPEC-01 — the attached documents in the prompt, the trace and the run log.
 * No DB: real executor + reviewer-core with a mock LLM and prepared documents.
 */

const fileDiff = (path: string) => `diff --git a/${path} b/${path}
--- a/${path}
+++ b/${path}
@@ -10,3 +10,4 @@
   port: 3000,
+  rateLimit: 100,
   redisUrl: x,`;

const REVIEW = { verdict: 'approve', summary: 'ok', score: 100, findings: [] };

const AGENT = {
  id: 'agent-1',
  name: 'Sec',
  provider: 'openai',
  model: 'gpt-4.1',
  systemPrompt: 'You are a reviewer.',
  version: 1,
  strategy: 'single-pass',
  ciFailOn: 'CRITICAL',
  repoIntel: false,
};

type Args = Parameters<ReviewRunExecutor['executeRuns']>;
const pull = {
  id: 'pr-1',
  repoId: 'repo-1',
  number: 482,
  title: 'Add rate limiting',
  base: 'main',
  headSha: 'abc',
  body: null,
} as unknown as Args[1];
const repoRow = { owner: 'acme', name: 'payments-api' } as unknown as Args[2];

const tokens = (text: string) => text.length;

function documents(
  docs: Pick<ReviewDocument, 'path' | 'text' | 'cut'>[],
  skipped: { path: string; reason: ContextSkipReason }[] = [],
): ReviewDocuments {
  const sized = docs.map((d) => ({ ...d, tokens: tokens(d.text) }));
  const totalTokens = sized.reduce((sum, d) => sum + d.tokens, 0);
  const attachedCount = docs.length + skipped.length;
  return {
    attachedCount,
    docs: sized,
    skipped,
    totalTokens,
    logLines: describeSelection(attachedCount, sized, skipped, totalTokens),
  };
}

const LINKED_API = 'Source: repo_doc specs/api.md@feat (github)\nPR VERSION OF API';
const LINKED_ISSUE = 'Source: issue #7 (github)\nISSUE TEXT\n[truncated]';
const intent: IntentForReview = {
  intent: null,
  specs: [LINKED_API, LINKED_ISSUE],
  specsRead: ['specs/api.md@feat', '#7'],
  specPaths: ['specs/api.md', null],
  cache: 'none',
  logLines: [],
  error: null,
};

const OWN = { path: 'specs/api.md', text: 'OWN RULE', cut: false };
const FROM_SKILL = { path: 'docs/skill.md', text: 'SKILL RULE\n[truncated]', cut: true };

async function run(
  opts: {
    forReview?: ProjectDocumentsProvider['forReview'];
    intent?: IntentForReview;
    agent?: Partial<typeof AGENT>;
    files?: string[];
  } = {},
) {
  const llm = new MockLLMProvider('openai', { structured: REVIEW });
  const container = {
    db: {},
    runBus: new RunBus(),
    git: new MockGitClient({ diff: (opts.files ?? ['src/config.ts']).map(fileDiff).join('\n') }),
    llm: async () => llm,
    tokenizer: { count: tokens },
    repoIntel: {
      getCallerSignatures: async () => [],
      getRepoMap: async () => ({ degraded: true, text: '', tokens: 0, cached: false }),
      getFileRank: async () => [],
    },
  } as unknown as Container;
  const traces: RunTrace[] = [];
  const statuses: string[] = [];
  const repo = {
    insertReview: async () => ({ id: 'review-1' }),
    insertFindings: async () => [],
    markReviewed: async () => undefined,
    saveRunSkills: async () => undefined,
    completeAgentRun: async (_runId: string, row: { status: string }) => statuses.push(row.status),
    saveRunTrace: async (_runId: string, trace: RunTrace) => traces.push(trace),
  } as unknown as ReviewRepository;
  const intentProvider: IntentProvider | undefined = opts.intent && {
    getForReview: async () => opts.intent!,
  };
  const executor = new ReviewRunExecutor(
    container,
    repo,
    {} as Container['agentsRepo'],
    { promptSkills: async () => [] },
    intentProvider,
    opts.forReview && { forReview: opts.forReview },
  );
  const agent = { ...AGENT, ...opts.agent } as unknown as AgentRow;
  await executor.executeRuns('ws', pull, repoRow, [{ agent, runId: 'run-1' }]);
  const prompts = llm.calls.map(
    (c) => (c.req as { messages: { content: string }[] }).messages[1]!.content,
  );
  const trace = traces[0]!;
  return { prompts, user: prompts[0]!, trace, statuses, log: trace.log.map((l) => l.msg) };
}

const sectionOf = (user: string) =>
  user.slice(
    user.indexOf('## Project context\n') + '## Project context\n'.length,
    user.indexOf('\n\n## Diff to review'),
  );

describe('ReviewRunExecutor — attached project documents', () => {
  afterEach(() => vi.restoreAllMocks());

  it('sends own → skill → PR documents and leaves out the PR version of an included path', async () => {
    const forReview = vi.fn(async () => documents([OWN, FROM_SKILL]));
    const { user, prompts } = await run({ forReview, intent });

    expect(forReview.mock.calls).toEqual([[{ workspaceId: 'ws', agentId: 'agent-1', repoId: 'repo-1' }]]);
    const at = ['`project-doc-*`', 'OWN RULE', 'SKILL RULE', 'ISSUE TEXT'].map((s) => user.indexOf(s));
    expect(at[0]).toBeGreaterThan(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(user).not.toContain('PR VERSION OF API');
    expect(prompts).toHaveLength(1);
  });

  it('keeps the PR version when the attached document was skipped', async () => {
    const forReview = async () => documents([], [{ path: 'specs/api.md', reason: 'not_found' }]);
    const { user, trace } = await run({ forReview, intent });
    expect(user).toContain('PR VERSION OF API');
    expect(trace.specs_read).toEqual(['specs/api.md@feat', '#7']);
    // Nothing attached was sent, so the prompt is the one from before the feature.
    expect(user).toBe((await run({ intent })).user);
  });

  it('does not depend on the repo-intel switch', async () => {
    const forReview = async () => documents([OWN]);
    const off = await run({ forReview, agent: { repoIntel: false } });
    const on = await run({ forReview, agent: { repoIntel: true } });
    expect(off.user).toContain('OWN RULE');
    expect(on.user).toBe(off.user);
  });

  it('sends the documents with every chunk of a map-reduce review', async () => {
    const { prompts } = await run({
      forReview: async () => documents([OWN]),
      agent: { strategy: 'map-reduce' },
      files: ['src/a.ts', 'src/b.ts'],
    });
    expect(prompts).toHaveLength(2);
    for (const prompt of prompts) expect(prompt).toContain('OWN RULE');
  });

  it('records order, sizes, cuts and skips in the trace, and the section exactly as sent', async () => {
    const skipped: { path: string; reason: ContextSkipReason }[] = [
      { path: 'docs/late.md', reason: 'over_limit' },
      { path: 'docs/blank.md', reason: 'empty' },
    ];
    const { user, trace } = await run({
      forReview: async () => documents([OWN, FROM_SKILL], skipped),
      intent,
    });
    expect(trace.specs_read).toEqual(['specs/api.md', 'docs/skill.md', '#7']);
    expect(trace.context_documents).toEqual({
      read: [
        { ref: 'specs/api.md', tokens: tokens(OWN.text), cut: false },
        { ref: 'docs/skill.md', tokens: tokens(FROM_SKILL.text), cut: true },
        { ref: '#7', tokens: tokens(LINKED_ISSUE), cut: true },
      ],
      skipped,
    });
    expect(trace.prompt_assembly.specs).toBe(sectionOf(user));
    expect(RunTrace.safeParse(trace).success).toBe(true);
  });

  it('logs the count, the size and every cut or skipped path, never the text', async () => {
    const { log } = await run({
      forReview: async () =>
        documents([OWN, FROM_SKILL], [{ path: 'docs/late.md', reason: 'over_limit' }]),
    });
    const cutTokens = tokens(FROM_SKILL.text);
    expect(log.filter((m) => m.startsWith('Project context:'))).toEqual([
      `Project context: 3 attached, 2 sent, ≈ ${tokens(OWN.text) + cutTokens} tokens`,
      `Project context: docs/skill.md cut to ≈ ${cutTokens} tokens (over the limit)`,
      'Project context: docs/late.md skipped (over the limit)',
    ]);
    expect(log.join('\n')).not.toMatch(/OWN RULE|SKILL RULE/);
  });

  it('completes the review with a log line when the documents cannot be prepared', async () => {
    const { log, statuses, user, trace } = await run({
      forReview: async () => {
        throw new Error('db down');
      },
      intent,
    });
    expect(statuses).toEqual(['done']);
    expect(log).toContain('project context unavailable — db down; continuing without it');
    expect(user).toContain('PR VERSION OF API');
    expect(trace.context_documents?.skipped).toEqual([]);
  });
});

describe('IntentService.getForReview — specPaths', () => {
  afterEach(() => vi.restoreAllMocks());

  it('gives the repository path of repo docs and null for other sources', async () => {
    vi.spyOn(IntentRepository.prototype, 'getPullForIntent').mockResolvedValue({
      id: 'pr-1',
      number: 1,
      title: 'T',
      branch: 'b',
      headSha: 'abc',
      clonePath: null,
      owner: 'acme',
      name: 'api',
      body: 'Fixes #471. See https://github.com/acme/api/blob/main/specs/a.md and docs/b.md',
    } as unknown as PullForIntent);
    vi.spyOn(IntentRepository.prototype, 'listFiles').mockResolvedValue([]);
    vi.spyOn(IntentRepository.prototype, 'listCommitMessages').mockResolvedValue([]);
    vi.spyOn(IntentRepository.prototype, 'get').mockResolvedValue(undefined);
    const github = new MockGitHubClient({ files: { 'specs/a.md': 'A', 'docs/b.md': 'B' } });
    const container = {
      db: {},
      github: async () => github,
      llm: async () => {
        throw new Error('no key');
      },
    } as unknown as Container;
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
    const res = await new IntentService(container).getForReview('ws', 'pr-1', log);

    expect(res.specsRead).toEqual(['#471', 'specs/a.md@main', 'docs/b.md']);
    expect(res.specPaths).toEqual([null, 'specs/a.md', 'docs/b.md']);
  });
});
