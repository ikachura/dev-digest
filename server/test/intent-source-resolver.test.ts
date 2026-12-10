import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { GitHubClient } from '@devdigest/shared';
import { MockGitHubClient } from '../src/adapters/mocks.js';
import { ConfigError } from '../src/platform/errors.js';
import { SafeFetchError, type fetchPublicText } from '../src/platform/safe-fetch.js';
import {
  resolveIntentSources,
  toSourceRecords,
  type SourceResolverDeps,
  type SourceResolverInput,
} from '../src/modules/intent/source-resolver.js';
import { parseDocLinks, parseIssueLinks } from '../src/modules/intent/links.domain.js';
import { MAX_SOURCE_CHARS, TRUNCATED_MARKER } from '../src/modules/intent/constants.js';
import type { ResolvedSource } from '../src/modules/intent/helpers.js';

/**
 * M3 U11 — the intent source resolver (D6–D8): every detected link yields one
 * source with a status; failures never throw. GitHub is a MockGitHubClient (or a
 * throwing stub), the external fetcher is a stub, the clone is a temp dir —
 * nothing reaches the network.
 */

const REPO = { owner: 'acme', name: 'payments-api' };

type Fetch = typeof fetchPublicText;
const noFetch: Fetch = vi.fn(async () => {
  throw new Error('fetch must not be called');
});

function input(body: string, extra: Partial<SourceResolverInput> = {}): SourceResolverInput {
  return {
    repo: REPO,
    headSha: 'abc123',
    title: 'Add rate limiting',
    body,
    branch: 'feat/rl',
    commits: ['Add limiter'],
    files: [{ path: 'src/rl.ts', additions: 3, deletions: 0, patch: null }],
    issueLinks: parseIssueLinks(body, REPO),
    docLinks: parseDocLinks(body, REPO),
    ...extra,
  };
}

function deps(over: Partial<SourceResolverDeps> = {}): SourceResolverDeps {
  return {
    github: async () => new MockGitHubClient(),
    cloneRoot: null,
    fetchText: noFetch,
    ...over,
  };
}

const byKind = (sources: ResolvedSource[], kind: ResolvedSource['kind']) =>
  sources.filter((s) => s.kind === kind);

/** A GitHub client whose getIssue / getFileContent throw what we tell them to. */
function failingGithub(err: unknown): GitHubClient {
  const gh = new MockGitHubClient();
  gh.getIssue = async () => {
    throw err;
  };
  gh.getFileContent = async () => {
    throw err;
  };
  return gh;
}

const httpErr = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });

describe('resolveIntentSources — issues', () => {
  it('reads a linked issue through GitHub → used', async () => {
    const out = await resolveIntentSources(deps(), input('Closes #471.'));
    const [issue] = byKind(out, 'issue');
    expect(issue).toMatchObject({ ref: '#471', status: 'used', via: 'github' });
    expect(issue!.text).toContain('Issue #471');
    expect(issue!.chars).toBe(issue!.text!.length);
  });

  it('issue 404 → not_found', async () => {
    const out = await resolveIntentSources(
      deps({ github: async () => failingGithub(httpErr(404)) }),
      input('Fixes #9'),
    );
    expect(byKind(out, 'issue')[0]).toMatchObject({ ref: '#9', status: 'not_found', chars: 0, text: null });
  });

  it('GitHub token missing (ConfigError) → not_fetched, other errors → error', async () => {
    const noToken = await resolveIntentSources(
      deps({
        github: async () => {
          throw new ConfigError('GITHUB_TOKEN is not configured');
        },
      }),
      input('Closes #1'),
    );
    expect(byKind(noToken, 'issue')[0]).toMatchObject({
      status: 'not_fetched',
      note: 'GitHub token not configured',
    });

    const boom = await resolveIntentSources(
      deps({ github: async () => failingGithub(httpErr(500)) }),
      input('Closes #1'),
    );
    expect(byKind(boom, 'issue')[0]).toMatchObject({ status: 'error', note: 'GitHub answered HTTP 500' });
  });

  it('does not touch GitHub when the body has no links', async () => {
    const github = vi.fn(async () => new MockGitHubClient());
    const out = await resolveIntentSources(deps({ github }), input('Just a description.'));
    expect(github).not.toHaveBeenCalled();
    expect(out.map((s) => s.kind)).toEqual(['title', 'description', 'branch', 'commits', 'files']);
  });
});

describe('resolveIntentSources — repo docs (github → patch → clone)', () => {
  let clone: string;
  beforeAll(async () => {
    clone = await mkdtemp(join(tmpdir(), 'intent-clone-'));
    await mkdir(join(clone, 'specs'), { recursive: true });
    await writeFile(join(clone, 'specs/old.md'), '# Old plan from the default branch');
  });
  afterAll(async () => {
    if (clone) await rm(clone, { recursive: true, force: true });
  });

  it('reads the doc at head via getFileContent → used / github', async () => {
    const getFileContent = vi.fn(async () => ({ content: '# Plan\nLimit to 100 rpm.', size: 24 }));
    const gh = Object.assign(new MockGitHubClient(), { getFileContent });
    const out = await resolveIntentSources(deps({ github: async () => gh }), input('See specs/plan.md'));
    expect(getFileContent).toHaveBeenCalledWith(REPO, 'specs/plan.md', 'abc123');
    expect(byKind(out, 'repo_doc')[0]).toMatchObject({
      ref: 'specs/plan.md',
      status: 'used',
      via: 'github',
      text: '# Plan\nLimit to 100 rpm.',
    });
  });

  it('GitHub null → rebuilds a file added in the PR from its patch → used / patch', async () => {
    const out = await resolveIntentSources(
      deps(),
      input('See specs/new.md', {
        files: [{ path: 'specs/new.md', additions: 2, deletions: 0, patch: '@@ -0,0 +1,2 @@\n+# New plan\n+Step 1' }],
      }),
    );
    expect(byKind(out, 'repo_doc')[0]).toMatchObject({
      ref: 'specs/new.md',
      status: 'used',
      via: 'patch',
      text: '# New plan\nStep 1',
    });
  });

  it('GitHub null, no added patch → local clone → used / clone with a note', async () => {
    const out = await resolveIntentSources(deps({ cloneRoot: clone }), input('Plan: specs/old.md'));
    const [doc] = byKind(out, 'repo_doc');
    expect(doc).toMatchObject({ ref: 'specs/old.md', status: 'used', via: 'clone' });
    expect(doc!.note).toMatch(/default branch/);
    expect(doc!.text).toBe('# Old plan from the default branch');
  });

  it('nowhere to be found → not_found; GitHub ConfigError with no fallback → not_fetched', async () => {
    const missing = await resolveIntentSources(deps({ cloneRoot: clone }), input('See specs/none.md'));
    expect(byKind(missing, 'repo_doc')[0]).toMatchObject({ status: 'not_found', chars: 0, text: null });

    const noToken = await resolveIntentSources(
      deps({
        github: async () => {
          throw new ConfigError('no token');
        },
      }),
      input('See specs/none.md'),
    );
    expect(byKind(noToken, 'repo_doc')[0]).toMatchObject({ status: 'not_fetched' });
  });

  it('GitHub ConfigError still falls back to the clone', async () => {
    const out = await resolveIntentSources(
      deps({
        cloneRoot: clone,
        github: async () => {
          throw new ConfigError('no token');
        },
      }),
      input('See specs/old.md'),
    );
    expect(byKind(out, 'repo_doc')[0]).toMatchObject({ status: 'used', via: 'clone' });
  });
});

describe('resolveIntentSources — external docs (SSRF-fenced fetcher)', () => {
  const URL_WITH_TOKEN = 'https://example.com/plans/rfc-12.md?token=SECRET123#part';

  it('fetches with allowLoopbackUrls:false and stores a redacted ref', async () => {
    const fetchText = vi.fn<Fetch>(async (url) => ({
      text: '# RFC 12',
      finalUrl: url,
      contentType: 'text/markdown',
    }));
    const out = await resolveIntentSources(deps({ fetchText }), input(`Plan: ${URL_WITH_TOKEN}`));
    expect(fetchText).toHaveBeenCalledTimes(1);
    expect(fetchText.mock.calls[0]![1]).toMatchObject({ allowLoopbackUrls: false });
    const [doc] = byKind(out, 'external_doc');
    expect(doc).toMatchObject({ ref: 'https://example.com/plans/rfc-12.md', status: 'used', via: 'http' });
    // the token never reaches a stored record
    expect(JSON.stringify(toSourceRecords(out))).not.toContain('SECRET123');
  });

  it("SafeFetchError 'http_status' 403 → not_fetched; 'fetch_failed' → error", async () => {
    const forbidden = await resolveIntentSources(
      deps({
        fetchText: async () => {
          throw new SafeFetchError('http_status', 'HTTP 403', 403);
        },
      }),
      input(`Plan: ${URL_WITH_TOKEN}`),
    );
    expect(byKind(forbidden, 'external_doc')[0]).toMatchObject({ status: 'not_fetched', chars: 0 });

    const failed = await resolveIntentSources(
      deps({
        fetchText: async () => {
          throw new SafeFetchError('fetch_failed', 'connection reset');
        },
      }),
      input(`Plan: ${URL_WITH_TOKEN}`),
    );
    expect(byKind(failed, 'external_doc')[0]).toMatchObject({ status: 'error', note: 'connection reset' });
  });

  it("SafeFetchError 'not_allowed' (private host) → not_fetched", async () => {
    const out = await resolveIntentSources(
      deps({
        fetchText: async () => {
          throw new SafeFetchError('not_allowed', 'host resolves to a private address');
        },
      }),
      input('Plan: https://intranet.example/spec.md'),
    );
    expect(byKind(out, 'external_doc')[0]).toMatchObject({ status: 'not_fetched' });
  });

  it('a redirect to a sign-in page → not_fetched', async () => {
    const out = await resolveIntentSources(
      deps({
        fetchText: async () => ({
          text: '<html>Sign in</html>',
          finalUrl: 'https://accounts.example.com/login?next=x',
          contentType: 'text/html',
        }),
      }),
      input('Plan: https://docs.example.com/plan.md'),
    );
    expect(byKind(out, 'external_doc')[0]).toMatchObject({ status: 'not_fetched', note: 'redirected to a sign-in page' });
  });
});

describe('resolveIntentSources — budget', () => {
  it('an over-cap source is truncated with the [truncated] marker', async () => {
    const big = 'x'.repeat(MAX_SOURCE_CHARS + 500);
    const gh = Object.assign(new MockGitHubClient(), {
      getFileContent: async () => ({ content: big, size: big.length }),
    });
    const out = await resolveIntentSources(deps({ github: async () => gh }), input('See specs/big.md'));
    const [doc] = byKind(out, 'repo_doc');
    expect(doc).toMatchObject({ status: 'truncated', chars: MAX_SOURCE_CHARS });
    expect(doc!.text!.endsWith(TRUNCATED_MARKER)).toBe(true);
  });

  it('every detected link appears exactly once in sources', async () => {
    const body = 'Closes #1, refs #2. Plan: specs/a.md and docs/b.md';
    const out = await resolveIntentSources(deps(), input(body));
    expect(byKind(out, 'issue').map((s) => s.ref)).toEqual(['#1', '#2']);
    expect(byKind(out, 'repo_doc').map((s) => s.ref)).toEqual(['specs/a.md', 'docs/b.md']);
  });
});

describe('resolveIntentSources — concurrency and the overall deadline', () => {
  it('resolves links concurrently and keeps them in link order', async () => {
    const started: string[] = [];
    const releases: (() => void)[] = [];
    const fetchText = vi.fn<Fetch>(
      (url) =>
        new Promise((resolve) => {
          started.push(url);
          releases.push(() => resolve({ text: `doc ${url}`, finalUrl: url, contentType: 'text/plain' }));
        }),
    );
    const pending = resolveIntentSources(
      deps({ fetchText }),
      input('Plans: https://a.example.com/plan.md https://b.example.com/spec.md'),
    );
    await vi.waitFor(() => expect(started).toHaveLength(2));
    releases.reverse().forEach((r) => r());
    const out = await pending;
    expect(byKind(out, 'external_doc').map((s) => [s.ref, s.status])).toEqual([
      ['https://a.example.com/plan.md', 'used'],
      ['https://b.example.com/spec.md', 'used'],
    ]);
  });

  it('a source still pending at the deadline becomes error "timed out"; the fetcher gets the deadline signal', async () => {
    const gh = new MockGitHubClient();
    gh.getIssue = () => new Promise(() => {});
    const fetchText = vi.fn<Fetch>(() => new Promise(() => {}));
    const out = await resolveIntentSources(
      deps({ github: async () => gh, fetchText, deadlineMs: 30 }),
      input('Closes #7. Plan: https://example.com/plan.md'),
    );
    expect(byKind(out, 'issue')).toEqual([
      expect.objectContaining({ ref: '#7', status: 'error', note: 'timed out' }),
    ]);
    expect(byKind(out, 'external_doc')).toEqual([
      expect.objectContaining({ ref: 'https://example.com/plan.md', status: 'error', note: 'timed out' }),
    ]);
    const signal = fetchText.mock.calls[0]![1].signal;
    expect(signal?.aborted).toBe(true);
  });
});
