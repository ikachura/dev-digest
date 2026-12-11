import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LLMProvider } from '@devdigest/shared';
import { MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import { ConfigError, NotFoundError } from '../src/platform/errors.js';
import type { Container } from '../src/platform/container.js';
import type { PinoLike } from '../src/platform/run-logger.js';
import { IntentService } from '../src/modules/intent/service.js';
import { IntentRepository, type CachedIntent, type PullForIntent } from '../src/modules/intent/repository.js';
import { computeIntentInputHash } from '../src/modules/intent/helpers.js';
import { linkRefs, parseDocLinks, parseIssueLinks } from '../src/modules/intent/links.domain.js';

/**
 * M3 U11 — IntentService (application layer) with no DB: the repository is
 * spied on, the feature-model lookup (a settings query) is mocked, GitHub/LLM
 * are mock ports on a minimal container, the external fetcher is a stub.
 * Covers the gate end-to-end, single-flight, failure semantics and the
 * never-throwing run pre-work (D3, D4, D11, D16).
 */

vi.mock('../src/modules/settings/feature-models.js', () => ({
  resolveFeatureModel: vi.fn(async () => ({ provider: 'openrouter', model: 'deepseek/deepseek-v4-flash' })),
}));

const WS = 'ws-1';
const PR_ID = 'pr-1';
const SECRET_BODY_PHRASE = 'TOP-SECRET-BODY-TEXT';

const EXTRACTION = {
  intent: 'Add rate limiting to public API endpoints.',
  in_scope: ['Token-bucket limiter'],
  out_of_scope: [],
  risk_areas: [{ label: 'Public API', kind: 'api' }],
  basis: 'stated',
  confidence: 'high',
  unexplained_files: [],
};

function pull(body: string | null, over: Partial<PullForIntent> = {}): PullForIntent {
  return {
    id: PR_ID,
    repoId: 'r1',
    number: 482,
    title: 'Add rate limiting',
    body,
    branch: 'feat/rl',
    headSha: 'abc123',
    owner: 'acme',
    name: 'payments-api',
    clonePath: null,
    ...over,
  };
}

function hashFor(p: PullForIntent): string {
  const repo = { owner: p.owner, name: p.name };
  return computeIntentInputHash({
    title: p.title,
    body: p.body,
    branch: p.branch,
    headSha: p.headSha,
    links: linkRefs(parseIssueLinks(p.body ?? '', repo), parseDocLinks(p.body ?? '', repo)),
  });
}

function cached(inputHash: string): CachedIntent {
  return {
    pr_id: PR_ID,
    intent: 'Cached intent.',
    in_scope: ['a'],
    out_of_scope: [],
    basis: 'stated',
    confidence: 'high',
    risk_areas: [],
    unexplained_files: [],
    sources: [],
    model: 'seed',
    provider: null,
    tokens_in: null,
    tokens_out: null,
    cost_usd: null,
    cost_estimated: false,
    generated_at: '2026-12-01T00:00:00.000Z',
    input_hash: inputHash,
  };
}

function stubRepo(p: PullForIntent | undefined, cachedRow?: CachedIntent) {
  vi.spyOn(IntentRepository.prototype, 'getPullForIntent').mockResolvedValue(p);
  vi.spyOn(IntentRepository.prototype, 'listFiles').mockResolvedValue([
    { path: 'src/rl.ts', additions: 10, deletions: 0, patch: null },
  ]);
  vi.spyOn(IntentRepository.prototype, 'listCommitMessages').mockResolvedValue(['Add limiter']);
  vi.spyOn(IntentRepository.prototype, 'get').mockResolvedValue(cachedRow);
  return vi.spyOn(IntentRepository.prototype, 'upsert').mockImplementation(async (prId, rec) => ({
    ...rec,
    pr_id: prId,
    generated_at: '2026-12-10T00:00:00.000Z',
  }));
}

function container(opts: { llm?: LLMProvider | (() => Promise<LLMProvider>); github?: MockGitHubClient } = {}) {
  const gh = opts.github ?? new MockGitHubClient();
  return {
    db: {},
    github: async () => gh,
    llm: async () => {
      if (typeof opts.llm === 'function') return opts.llm();
      if (opts.llm) return opts.llm;
      throw new ConfigError('OPENROUTER_API_KEY is not configured');
    },
  } as unknown as Container;
}

function fakeLog() {
  const info = vi.fn();
  const warn = vi.fn();
  return { log: { info, warn, error: vi.fn(), debug: vi.fn() } as unknown as PinoLike, info, warn };
}

const intentLlm = (extraction: object = EXTRACTION) =>
  new MockLLMProvider('openai', { structuredBySchema: { IntentExtraction: extraction } });

const noFetch = vi.fn(async () => {
  throw new Error('no external fetch expected');
});

afterEach(() => vi.restoreAllMocks());

describe('IntentService — code gate through the service', () => {
  it('empty body and no links → basis inferred, confidence low (model said stated/high)', async () => {
    const upsert = stubRepo(pull(''));
    const svc = new IntentService(container({ llm: intentLlm() }), { fetchText: noFetch });
    const res = await svc.get(WS, PR_ID, fakeLog().log);

    expect(res.state).toBe('fresh');
    expect(res.intent).toMatchObject({ basis: 'inferred', confidence: 'low' });
    expect(upsert.mock.calls[0]![1]).toMatchObject({ basis: 'inferred', confidence: 'low' });
  });

  it('a linked doc that cannot be read caps confidence at medium and is listed in sources', async () => {
    stubRepo(pull('Implements the plan in specs/missing.md'));
    const svc = new IntentService(container({ llm: intentLlm() }), { fetchText: noFetch });
    const res = await svc.get(WS, PR_ID, fakeLog().log);

    expect(res.intent).toMatchObject({ basis: 'stated', confidence: 'medium' });
    expect(res.intent!.sources).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: 'repo_doc', ref: 'specs/missing.md', status: 'not_found' })]),
    );
  });

  it('a read linked doc keeps high confidence and reaches the model prompt', async () => {
    stubRepo(pull('Implements specs/plan.md'));
    const llm = intentLlm();
    const github = new MockGitHubClient({ files: { 'specs/plan.md': '# Plan\nUse a token bucket.' } });
    const svc = new IntentService(container({ llm, github }), { fetchText: noFetch });
    const res = await svc.get(WS, PR_ID, fakeLog().log);

    expect(res.intent).toMatchObject({ confidence: 'high' });
    expect(res.intent!.sources).toEqual(
      expect.arrayContaining([expect.objectContaining({ ref: 'specs/plan.md', status: 'used', via: 'github' })]),
    );
    const req = llm.calls[0]!.req as { messages: { role: string; content: string }[] };
    expect(req.messages.find((m) => m.role === 'user')!.content).toContain('Use a token bucket.');
  });
});

describe('IntentService — cache, single-flight, failures', () => {
  it('a fresh cache is returned with no LLM call; a changed hash recomputes', async () => {
    const p = pull('Add a limiter.');
    stubRepo(p, cached(hashFor(p)));
    const llm = intentLlm();
    const svc = new IntentService(container({ llm }), { fetchText: noFetch });

    const hit = await svc.get(WS, PR_ID, fakeLog().log);
    expect(hit).toMatchObject({ state: 'fresh', intent: { intent: 'Cached intent.' } });
    expect(llm.calls).toHaveLength(0);
    expect(hit.intent).not.toHaveProperty('input_hash');

    vi.spyOn(IntentRepository.prototype, 'get').mockResolvedValue(cached('old-hash'));
    const miss = await svc.get(WS, PR_ID, fakeLog().log);
    expect(llm.calls).toHaveLength(1);
    expect(miss.intent!.intent).toBe(EXTRACTION.intent);
  });

  it('regenerate forces a compute even with a fresh cache', async () => {
    const p = pull('Add a limiter.');
    stubRepo(p, cached(hashFor(p)));
    const llm = intentLlm();
    const res = await new IntentService(container({ llm }), { fetchText: noFetch }).regenerate(WS, PR_ID, fakeLog().log);
    expect(llm.calls).toHaveLength(1);
    expect(res.state).toBe('fresh');
  });

  it('two concurrent get() on two service instances → one LLM call (shared single-flight)', async () => {
    stubRepo(pull('Add a limiter.'));
    const llm = intentLlm();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow = {
      ...llm,
      completeStructured: async (req: Parameters<LLMProvider['completeStructured']>[0]) => {
        await gate;
        return llm.completeStructured(req);
      },
    } as unknown as LLMProvider;

    const a = new IntentService(container({ llm: slow }), { fetchText: noFetch });
    const b = new IntentService(container({ llm: slow }), { fetchText: noFetch });
    const pa = a.get(WS, PR_ID, fakeLog().log);
    const pb = b.get(WS, PR_ID, fakeLog().log);
    await new Promise((r) => setTimeout(r, 20));
    release();
    const [ra, rb] = await Promise.all([pa, pb]);

    expect(llm.calls).toHaveLength(1);
    expect(ra).toEqual(rb);
    expect(ra.state).toBe('fresh');
  });

  it('LLM throws with a cached record → 200-shape stale response with error, nothing upserted', async () => {
    const upsert = stubRepo(pull('New body'), cached('old-hash'));
    const broken = intentLlm();
    broken.completeStructured = async () => {
      throw new Error('upstream 502');
    };
    const res = await new IntentService(container({ llm: broken }), { fetchText: noFetch }).get(WS, PR_ID, fakeLog().log);

    expect(res.state).toBe('stale');
    expect(res.intent!.intent).toBe('Cached intent.');
    expect(res.error).toEqual({ code: 'llm_failed', message: 'upstream 502' });
    expect(upsert).not.toHaveBeenCalled();
  });

  it('LLM throws with no cache → intent null, state missing', async () => {
    stubRepo(pull('New body'));
    const broken = intentLlm();
    broken.completeStructured = async () => {
      throw new Error('timeout');
    };
    const res = await new IntentService(container({ llm: broken }), { fetchText: noFetch }).get(WS, PR_ID, fakeLog().log);
    expect(res).toEqual({ intent: null, state: 'missing', error: { code: 'llm_failed', message: 'timeout' } });
  });

  it('no model key (ConfigError) → error code no_model_key', async () => {
    stubRepo(pull('New body'));
    const res = await new IntentService(container(), { fetchText: noFetch }).get(WS, PR_ID, fakeLog().log);
    expect(res.state).toBe('missing');
    expect(res.error?.code).toBe('no_model_key');
  });

  it('no model key → no_model_key before any outbound call (no GitHub, no external fetch)', async () => {
    stubRepo(pull('Fixes #12. Plan: https://example.com/plan.md and docs/plan.md'));
    const gh = new MockGitHubClient();
    const getIssue = vi.spyOn(gh, 'getIssue');
    const getFileContent = vi.spyOn(gh, 'getFileContent');
    const github = vi.fn(async () => gh);
    const fetchText = vi.fn(async () => {
      throw new Error('no external fetch expected');
    });
    const c = { ...(container() as object), github } as unknown as Container;
    const res = await new IntentService(c, { fetchText }).get(WS, PR_ID, fakeLog().log);

    expect(res.error?.code).toBe('no_model_key');
    expect(github).not.toHaveBeenCalled();
    expect(getIssue).not.toHaveBeenCalled();
    expect(getFileContent).not.toHaveBeenCalled();
    expect(fetchText).not.toHaveBeenCalled();
  });

  it('unknown PR → NotFoundError (the route maps it to 404)', async () => {
    stubRepo(undefined);
    await expect(
      new IntentService(container({ llm: intentLlm() }), { fetchText: noFetch }).get(WS, PR_ID, fakeLog().log),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('IntentService — logging (AC6)', () => {
  it('one structured pino line per compute, with no body text', async () => {
    stubRepo(pull(`${SECRET_BODY_PHRASE}. See specs/plan.md`));
    const github = new MockGitHubClient({ files: { 'specs/plan.md': 'DOC-TEXT-NEVER-LOGGED' } });
    const { log, info, warn } = fakeLog();
    await new IntentService(container({ llm: intentLlm(), github }), { fetchText: noFetch }).get(WS, PR_ID, log);

    expect(info).toHaveBeenCalledTimes(1);
    const [fields, msg] = info.mock.calls[0]!;
    expect(msg).toBe('intent computed');
    expect(fields).toMatchObject({
      prId: PR_ID,
      cache: 'miss',
      model: 'deepseek/deepseek-v4-flash',
      provider: 'openrouter',
      tokensIn: 100,
      tokensOut: 50,
      costUsd: 0.001,
    });
    expect(fields.sources).toEqual(
      expect.arrayContaining([{ kind: 'repo_doc', ref: 'specs/plan.md', status: 'used', chars: 21 }]),
    );
    const logged = JSON.stringify([info.mock.calls, warn.mock.calls]);
    expect(logged).not.toContain(SECRET_BODY_PHRASE);
    expect(logged).not.toContain('DOC-TEXT-NEVER-LOGGED');
  });

  it('a cache hit logs cache:"hit"', async () => {
    const p = pull('Add a limiter.');
    stubRepo(p, cached(hashFor(p)));
    const { log, info } = fakeLog();
    await new IntentService(container({ llm: intentLlm() }), { fetchText: noFetch }).get(WS, PR_ID, log);
    expect(info.mock.calls[0]![0]).toMatchObject({ prId: PR_ID, cache: 'hit' });
  });
});

describe('IntentService.getForReview — run pre-work never throws', () => {
  it('cache hit: returns the intent, resolved specs and "cached" log lines with no LLM call', async () => {
    const p = pull('Implements specs/plan.md');
    stubRepo(p, cached(hashFor(p)));
    const llm = intentLlm();
    const github = new MockGitHubClient({ files: { 'specs/plan.md': '# Plan' } });
    const res = await new IntentService(container({ llm, github }), { fetchText: noFetch }).getForReview(
      WS,
      PR_ID,
      fakeLog().log,
    );

    expect(llm.calls).toHaveLength(0);
    expect(res.cache).toBe('hit');
    expect(res.intent!.intent).toBe('Cached intent.');
    expect(res.specsRead).toEqual(['specs/plan.md']);
    expect(res.specs[0]).toContain('Source: repo_doc specs/plan.md (github)');
    expect(res.logLines[0]).toMatch(/^Sources \(\d+\):/);
    expect(res.logLines).toContain('cached (generated 2026-12-01T00:00:00.000Z)');
    expect(res.logLines).toContain('stated · high');
  });

  it('cache miss: computes once and logs provider/model · tokens · cost', async () => {
    stubRepo(pull('Add a limiter.'));
    const llm = intentLlm();
    const res = await new IntentService(container({ llm }), { fetchText: noFetch }).getForReview(WS, PR_ID, fakeLog().log);
    expect(llm.calls).toHaveLength(1);
    expect(res.cache).toBe('miss');
    expect(res.error).toBeNull();
    expect(res.logLines.some((l) => /^openrouter\/deepseek\/deepseek-v4-flash · 100→50 tok · \$0\.001000 · \d+ms$/.test(l))).toBe(
      true,
    );
  });

  it('no model key: intent null, error kept, an "intent unavailable" line, specs still returned', async () => {
    stubRepo(pull('Implements specs/plan.md'));
    const github = new MockGitHubClient({ files: { 'specs/plan.md': '# Plan' } });
    const res = await new IntentService(container({ github }), { fetchText: noFetch }).getForReview(WS, PR_ID, fakeLog().log);
    expect(res.intent).toBeNull();
    expect(res.error?.code).toBe('no_model_key');
    expect(res.specsRead).toEqual(['specs/plan.md']);
    expect(res.logLines.at(-1)).toMatch(/^intent unavailable — .*; continuing without it$/);
  });

  it('repository failure → resolves (no throw) with an "intent unavailable" line', async () => {
    vi.spyOn(IntentRepository.prototype, 'getPullForIntent').mockRejectedValue(new Error('db down'));
    const res = await new IntentService(container({ llm: intentLlm() }), { fetchText: noFetch }).getForReview(
      WS,
      PR_ID,
      fakeLog().log,
    );
    expect(res).toMatchObject({ intent: null, cache: 'none', specs: [], error: { code: 'llm_failed', message: 'db down' } });
    expect(res.logLines).toEqual(['intent unavailable — db down; continuing without it']);
  });

  it('unknown PR → resolves with error pr_not_found', async () => {
    stubRepo(undefined);
    const res = await new IntentService(container({ llm: intentLlm() }), { fetchText: noFetch }).getForReview(
      WS,
      PR_ID,
      fakeLog().log,
    );
    expect(res.error?.code).toBe('pr_not_found');
    expect(res.intent).toBeNull();
  });
});
