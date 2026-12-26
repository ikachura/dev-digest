import { describe, it, expect, vi } from 'vitest';
import { Octokit } from 'octokit';
import { ArtifactTooLargeError, type CommitFilesPayload } from '@devdigest/shared';
import { OctokitGitHubClient } from '../src/adapters/github/octokit.js';
import { MockGitHubClient } from '../src/adapters/mocks.js';

const repo = { owner: 'acme', name: 'api' };

function clientWith(rest: Record<string, unknown>): OctokitGitHubClient {
  const client = new OctokitGitHubClient('test-token');
  (client as unknown as { octokit: unknown }).octokit = { rest };
  return client;
}

const httpError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });

/** A tiny Git Data API: a tree is its base plus the entries, so equal trees get equal ids. */
function gitStub(opts: { branch?: string | Error; /** Commits whose tree already has the files. */ upToDate?: string[] }) {
  const refs: Record<string, string | Error> = {
    'heads/main': 'main-commit',
    'heads/devdigest/ci': opts.branch ?? httpError(404),
  };
  return {
    getRef: vi.fn(async ({ ref }: { ref: string }) => {
      const sha = refs[ref] ?? httpError(404);
      if (sha instanceof Error) throw sha;
      return { data: { object: { sha } } };
    }),
    getCommit: vi.fn(async ({ commit_sha }: { commit_sha: string }) => ({
      data: { tree: { sha: `tree-of-${commit_sha}` } },
    })),
    createBlob: vi.fn(async ({ content }: { content: string }) => ({
      data: { sha: `blob-${content.length}` },
    })),
    createTree: vi.fn(async ({ base_tree }: { base_tree: string; tree: unknown[] }) => ({
      data: { sha: opts.upToDate?.some((c) => base_tree === `tree-of-${c}`)
          ? base_tree
          : `${base_tree}+files` },
    })),
    createCommit: vi.fn(async (_: { tree: string; parents: string[] }) => ({
      data: { sha: 'new-commit' },
    })),
    createRef: vi.fn(async (_: unknown) => ({})),
    updateRef: vi.fn(async (_: unknown) => ({})),
  };
}

const writes = (g: ReturnType<typeof gitStub>) =>
  [g.createBlob, g.createTree, g.createCommit, g.createRef, g.updateRef].reduce(
    (n, f) => n + f.mock.calls.length,
    0,
  );

const payload = (patch: Partial<CommitFilesPayload> = {}): CommitFilesPayload => ({
  branch: 'devdigest/ci',
  base: 'main',
  message: 'Add DevDigest CI review',
  start_from_base: true,
  files: [
    { path: 'a.md', contents: 'a' },
    { path: 'runner.mjs', contents: 'x'.repeat(1_600_000) },
  ],
  ...patch,
});

describe('commitFiles (U1.4)', () => {
  it('commits nothing when the base branch already has the same files', async () => {
    const git = gitStub({ upToDate: ['main-commit'], branch: 'old-commit' });
    const res = await clientWith({ git }).commitFiles(repo, payload());
    expect(res).toEqual({ branch: 'devdigest/ci', changed: false });
    expect(git.createCommit).not.toHaveBeenCalled();
    expect(git.updateRef).not.toHaveBeenCalled();
  });

  it('creates the branch from the base, with one blob per file and trees of blob ids', async () => {
    const git = gitStub({});
    const res = await clientWith({ git }).commitFiles(repo, payload());
    expect(res.changed).toBe(true);
    expect(git.createBlob).toHaveBeenCalledTimes(2);
    expect(git.createBlob.mock.calls[1]![0].content).toHaveLength(1_600_000);
    expect(git.createTree).toHaveBeenCalledTimes(1);
    expect(git.createTree.mock.calls[0]![0]).toMatchObject({
      base_tree: 'tree-of-main-commit',
      tree: [
        { path: 'a.md', mode: '100644', type: 'blob', sha: 'blob-1' },
        { path: 'runner.mjs', mode: '100644', type: 'blob', sha: 'blob-1600000' },
      ],
    });
    expect(git.createCommit.mock.calls[0]![0].parents).toEqual(['main-commit']);
    expect(git.createRef.mock.calls[0]![0]).toMatchObject({
      ref: 'refs/heads/devdigest/ci',
      sha: 'new-commit',
    });
  });

  it('without an open PR starts again from the base, also when the old branch exists', async () => {
    const git = gitStub({ branch: 'old-commit' });
    await clientWith({ git }).commitFiles(repo, payload());
    expect(git.createCommit.mock.calls[0]![0]).toMatchObject({
      parents: ['main-commit'],
      tree: 'tree-of-main-commit+files',
    });
    expect(git.updateRef.mock.calls[0]![0]).toMatchObject({
      ref: 'heads/devdigest/ci',
      force: true,
    });
  });

  it('with an open PR commits on top of the branch without force', async () => {
    const git = gitStub({ branch: 'pr-commit' });
    await clientWith({ git }).commitFiles(repo, payload({ start_from_base: false }));
    expect(git.createBlob).toHaveBeenCalledTimes(2);
    expect(git.createCommit.mock.calls[0]![0]).toMatchObject({
      parents: ['pr-commit'],
      tree: 'tree-of-pr-commit+files',
    });
    expect(git.updateRef.mock.calls[0]![0]).toMatchObject({ force: false });
  });

  it('with an open PR commits also when only the base branch has the same files', async () => {
    const git = gitStub({ branch: 'pr-commit', upToDate: ['main-commit'] });
    const res = await clientWith({ git }).commitFiles(repo, payload({ start_from_base: false }));
    expect(res.changed).toBe(true);
    expect(git.createCommit.mock.calls[0]![0].parents).toEqual(['pr-commit']);
    expect(git.updateRef.mock.calls[0]![0]).toMatchObject({ sha: 'new-commit', force: false });
  });

  it('with an open PR commits nothing when its branch already has the same files', async () => {
    const git = gitStub({ branch: 'pr-commit', upToDate: ['pr-commit'] });
    const res = await clientWith({ git }).commitFiles(repo, payload({ start_from_base: false }));
    expect(res.changed).toBe(false);
    expect(git.createCommit).not.toHaveBeenCalled();
    expect(git.updateRef).not.toHaveBeenCalled();
  });

  it('a 500 of getRef is an error, not "no branch"', async () => {
    const git = gitStub({ branch: httpError(500) });
    await expect(clientWith({ git }).commitFiles(repo, payload())).rejects.toMatchObject({
      status: 500,
    });
    expect(writes(git)).toBe(0);
  });

  it('refuses an export branch equal to the base branch before any write', async () => {
    const git = gitStub({});
    await expect(
      clientWith({ git }).commitFiles(repo, payload({ base: 'devdigest/ci' })),
    ).rejects.toThrow('base branch');
    expect(writes(git)).toBe(0);
  });
});

describe('findOpenPr', () => {
  it('returns the branch the PR goes to', async () => {
    const list = vi.fn(async () => ({
      data: [{ html_url: 'https://github.com/acme/api/pull/5', base: { ref: 'develop' } }],
    }));
    expect(await clientWith({ pulls: { list } }).findOpenPr(repo, 'devdigest/ci')).toEqual({
      url: 'https://github.com/acme/api/pull/5',
      base: 'develop',
    });
  });
});

describe('actionsSecretStatus (U1.5)', () => {
  const status = (own: number, org: (string[] | Error)[] = []) => {
    const actions = {
      getRepoSecret: vi.fn(async () => {
        if (own !== 200) throw httpError(own);
        return { data: { name: 'KEY' } };
      }),
      listRepoOrganizationSecrets: vi.fn(async ({ page }: { page: number }) => {
        const names = org[page - 1] ?? [];
        if (names instanceof Error) throw names;
        return { data: { secrets: names.map((name) => ({ name })) } };
      }),
    };
    return clientWith({ actions }).actionsSecretStatus(repo, 'KEY');
  };

  it('ready: a secret of the repository or of the organization, on any page', async () => {
    expect(await status(200)).toBe('ready');
    expect(await status(404, [['OTHER', 'KEY']])).toBe('ready');
    expect(await status(404, [Array(100).fill('OTHER'), ['KEY']])).toBe('ready');
  });

  it('not_set: neither has it', async () => {
    expect(await status(404, [['OTHER']])).toBe('not_set');
  });

  it("can't check: no right to ask, or the repository is not visible", async () => {
    expect(await status(403)).toBe('cant_check');
    expect(await status(404, [httpError(404)])).toBe('cant_check');
  });

  it("can't check: GitHub does not answer in time", async () => {
    vi.useFakeTimers();
    try {
      const actions = { getRepoSecret: () => new Promise(() => {}) };
      const res = clientWith({ actions }).actionsSecretStatus(repo, 'KEY');
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await res).toBe('cant_check');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('listWorkflowRuns', () => {
  const opts = { workflow: 'devdigest-review.yml', createdAfter: new Date(0), limit: 50 };
  const list = (res: unknown) => {
    const listWorkflowRuns = vi.fn(async (_: unknown) => {
      if (res instanceof Error) throw res;
      return { data: { workflow_runs: res } };
    });
    return {
      listWorkflowRuns,
      runs: clientWith({ actions: { listWorkflowRuns } }).listWorkflowRuns(repo, opts),
    };
  };
  const pull = (number: number, repoId: number) => ({ number, base: { repo: { id: repoId } } });
  const run = {
    id: 9,
    run_attempt: 2,
    status: 'completed',
    conclusion: 'success',
    event: 'pull_request',
    path: '.github/workflows/devdigest-review.yml',
    head_sha: 'c'.repeat(40),
    head_branch: 'feature',
    repository: { id: 7 },
    head_repository: null,
    pull_requests: [pull(1, 99), pull(3, 7)],
    created_at: '2026-12-01T00:00:00Z',
    run_started_at: '2026-12-02T00:00:00Z',
  };

  it('asks for the window and maps a run; a PR of another repository does not count', async () => {
    const { runs, listWorkflowRuns } = list([
      run,
      { ...run, pull_requests: [pull(3, 7), pull(4, 7)] },
    ]);
    const [first, second] = await runs;
    expect(first).toEqual({
      id: 9,
      attempt: 2,
      status: 'completed',
      conclusion: 'success',
      event: 'pull_request',
      path: '.github/workflows/devdigest-review.yml',
      head_sha: 'c'.repeat(40),
      head_branch: 'feature',
      repository_id: 7,
      head_repository_id: null,
      pr_number: 3,
      started_at: '2026-12-02T00:00:00Z',
    });
    expect(second!.pr_number).toBeNull();
    expect(listWorkflowRuns.mock.calls[0]![0]).toMatchObject({
      workflow_id: 'devdigest-review.yml',
      created: '>=1970-01-01T00:00:00.000Z',
      per_page: 50,
    });
  });

  it('a missing workflow gives [], a missing right throws', async () => {
    expect(await list(httpError(404)).runs).toEqual([]);
    await expect(list(httpError(403)).runs).rejects.toMatchObject({ status: 403 });
  });
});

describe('downloadArtifact', () => {
  /** The real Octokit over a stubbed fetch, so its option for the unread body is tested too. */
  function download(chunks: number, maxBytes: number) {
    let pulled = 0;
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>(
      {
        pull(c) {
          if (pulled === chunks) return c.close();
          pulled++;
          c.enqueue(new Uint8Array(1000).fill(pulled));
        },
        cancel,
      },
      { highWaterMark: 0 },
    );
    const fetch = vi.fn(
      async () => new Response(body, { headers: { 'content-type': 'application/zip' } }),
    );
    const client = new OctokitGitHubClient('test-token');
    (client as unknown as { octokit: unknown }).octokit = new Octokit({ request: { fetch } });
    return { res: client.downloadArtifact(repo, 5, maxBytes), pulled: () => pulled, cancel };
  }

  it('returns the bytes up to the limit', async () => {
    const bytes = await download(3, 3000).res;
    expect(bytes).toHaveLength(3000);
    expect([bytes[0], bytes[2999]]).toEqual([1, 3]);
  });

  it('stops reading above the limit when no length was announced', async () => {
    const d = download(1000, 2500);
    await expect(d.res).rejects.toBeInstanceOf(ArtifactTooLargeError);
    expect(d.pulled()).toBe(3);
    expect(d.cancel).toHaveBeenCalled();
  });
});

describe('getRepository and getPullRefs', () => {
  it('return the numeric id, the default branch and the refs of a PR', async () => {
    const client = clientWith({
      repos: { get: async () => ({ data: { id: 42, default_branch: 'trunk', name: 'api' } }) },
      pulls: {
        get: async ({ pull_number }: { pull_number: number }) => {
          if (pull_number !== 1) throw httpError(pull_number);
          return { data: { base: { repo: { id: 42 } }, head: { ref: 'feature' } } };
        },
      },
    });
    expect(await client.getRepository(repo)).toEqual({ id: 42, default_branch: 'trunk' });
    expect(await client.getPullRefs(repo, 1)).toEqual({ base_repo_id: 42, head_ref: 'feature' });
    expect(await client.getPullRefs(repo, 404)).toBeNull();
    await expect(client.getPullRefs(repo, 403)).rejects.toMatchObject({ status: 403 });
  });
});

describe('MockGitHubClient', () => {
  it('gives a value, throws an Error, asks a function, and records the calls', async () => {
    const gh = new MockGitHubClient({
      repository: { id: 5, default_branch: 'dev' },
      commit: httpError(403),
      runArtifacts: (_repo, runId) => [{ id: runId, name: 'x', size: 1, expired: false }],
      artifactZip: new Uint8Array(10),
    });
    expect((await gh.getRepository(repo)).id).toBe(5);
    await expect(gh.commitFiles(repo, payload())).rejects.toMatchObject({ status: 403 });
    expect(gh.committed).toEqual([]);
    expect((await gh.listRunArtifacts(repo, 8))[0]!.id).toBe(8);
    await expect(gh.downloadArtifact(repo, 1, 9)).rejects.toBeInstanceOf(ArtifactTooLargeError);
    expect(gh.calls.map((c) => c.method)).toEqual([
      'getRepository',
      'commitFiles',
      'listRunArtifacts',
      'downloadArtifact',
    ]);
  });
});
