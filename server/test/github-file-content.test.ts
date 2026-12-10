import { describe, it, expect, vi } from 'vitest';
import {
  OctokitGitHubClient,
  MAX_FILE_CONTENT_BYTES,
} from '../src/adapters/github/octokit.js';
import { MockGitHubClient } from '../src/adapters/mocks.js';

const repo = { owner: 'acme', name: 'payments-api' };

/** Swap the private Octokit instance for a stub exposing only repos.getContent. */
function clientWith(getContent: ReturnType<typeof vi.fn>): OctokitGitHubClient {
  const client = new OctokitGitHubClient('test-token');
  (client as unknown as { octokit: unknown }).octokit = { rest: { repos: { getContent } } };
  return client;
}

function httpError(status: number): Error & { status: number } {
  return Object.assign(new Error(`HTTP ${status}`), { status });
}

describe('OctokitGitHubClient.getFileContent', () => {
  it('decodes base64 file content and passes owner/repo/path/ref through', async () => {
    const text = '# Plan\n\nRate-limit public endpoints — ✓ unicode\n';
    const getContent = vi.fn().mockResolvedValue({
      data: {
        type: 'file',
        size: Buffer.byteLength(text, 'utf8'),
        encoding: 'base64',
        content: Buffer.from(text, 'utf8').toString('base64'),
      },
    });
    const res = await clientWith(getContent).getFileContent(repo, 'specs/plan.md', 'abc123');
    expect(res).toEqual({ content: text, size: Buffer.byteLength(text, 'utf8') });
    expect(getContent).toHaveBeenCalledWith({
      owner: 'acme',
      repo: 'payments-api',
      path: 'specs/plan.md',
      ref: 'abc123',
    });
  });

  it('returns null on 404 without retrying', async () => {
    const getContent = vi.fn().mockRejectedValue(httpError(404));
    const res = await clientWith(getContent).getFileContent(repo, 'missing.md', 'abc123');
    expect(res).toBeNull();
    expect(getContent).toHaveBeenCalledTimes(1);
  });

  it('returns null for a directory (array payload)', async () => {
    const getContent = vi.fn().mockResolvedValue({
      data: [{ type: 'file', name: 'a.md', path: 'docs/a.md' }],
    });
    expect(await clientWith(getContent).getFileContent(repo, 'docs', 'abc123')).toBeNull();
  });

  it('returns null for a non-file entry (symlink / submodule)', async () => {
    const getContent = vi.fn().mockResolvedValue({
      data: { type: 'symlink', size: 10, target: 'other.md' },
    });
    expect(await clientWith(getContent).getFileContent(repo, 'link.md', 'abc123')).toBeNull();
  });

  it('returns null for a file over the size cap', async () => {
    const getContent = vi.fn().mockResolvedValue({
      data: {
        type: 'file',
        size: MAX_FILE_CONTENT_BYTES + 1,
        encoding: 'base64',
        content: Buffer.from('x').toString('base64'),
      },
    });
    expect(await clientWith(getContent).getFileContent(repo, 'big.md', 'abc123')).toBeNull();
  });

  it('rethrows non-404 client errors', async () => {
    const getContent = vi.fn().mockRejectedValue(httpError(403));
    await expect(
      clientWith(getContent).getFileContent(repo, 'secret.md', 'abc123'),
    ).rejects.toMatchObject({ status: 403 });
  });
});

describe('MockGitHubClient.getFileContent', () => {
  it('serves opts.files by path and returns null for a missing path', async () => {
    const gh = new MockGitHubClient({ files: { 'specs/plan.md': 'héllo' } });
    expect(await gh.getFileContent(repo, 'specs/plan.md', 'sha')).toEqual({
      content: 'héllo',
      size: Buffer.byteLength('héllo', 'utf8'),
    });
    expect(await gh.getFileContent(repo, 'nope.md', 'sha')).toBeNull();
  });

  it('returns null for every path when no files are configured', async () => {
    expect(await new MockGitHubClient().getFileContent(repo, 'a.md', 'sha')).toBeNull();
  });
});
