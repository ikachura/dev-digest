import { Octokit } from 'octokit';
import type {
  GitHubClient,
  MergedPulls,
  RepoRef,
  PrMeta,
  PrDetail,
  PrStatus,
  GitHubReviewPayload,
  CreateReviewCommentInput,
  PrReviewComment,
  OpenPrPayload,
  CommitFilesPayload,
  IssueMeta,
  RunArtifact,
  WorkflowRun,
} from '@devdigest/shared';
import { withRetry, withTimeout } from '../../platform/resilience.js';
import { fetchMergedPulls } from './merged-pulls.js';
import {
  actionsSecretStatus,
  downloadArtifact,
  getPullRefs,
  getRepository,
  listRunArtifacts,
  listWorkflowRuns,
} from './actions.js';

const TIMEOUT = 30_000;
/** A commit uploads a 1.6 MB file, and Octokit sends writes one per second. */
const COMMIT_TIMEOUT = 120_000;
const SECRET_TIMEOUT = 10_000;
/** getFileContent refuses files above this size (bytes). */
export const MAX_FILE_CONTENT_BYTES = 256 * 1024;

function mapStatus(state: string, merged: boolean | undefined): PrStatus {
  if (merged) return 'merged';
  if (state === 'closed') return 'closed';
  return 'open';
}

/**
 * One deadline for all requests of `fn`. Octokit retries 5xx by itself; the signal
 * keeps a request it delayed past the deadline from being sent.
 */
function withDeadline<T>(ms: number, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  return withTimeout(fn(AbortSignal.timeout(ms)), ms);
}

/**
 * GitHubClient over Octokit REST — thin. PAT auth (fine-grained).
 * Reads PR list/detail/files/commits/issue; posts reviews; opens PRs.
 */
export class OctokitGitHubClient implements GitHubClient {
  private octokit: Octokit;

  constructor(token: string) {
    this.octokit = new Octokit({ auth: token });
  }

  async listPullRequests(repo: RepoRef): Promise<PrMeta[]> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          // Fetch open + recently merged/closed (most-recently-updated first) so
          // the list shows which PRs are merged vs still open — not just open.
          const res = await this.octokit.rest.pulls.list({
            owner: repo.owner,
            repo: repo.name,
            state: 'all',
            sort: 'updated',
            direction: 'desc',
            per_page: 50,
          });
          return res.data.map((pr) => ({
            number: pr.number,
            title: pr.title,
            author: pr.user?.login ?? 'unknown',
            branch: pr.head.ref,
            base: pr.base.ref,
            head_sha: pr.head.sha,
            additions: 0,
            deletions: 0,
            files_count: 0, // not present on the list payload; populated by getPullRequest
            status: mapStatus(pr.state, Boolean(pr.merged_at)) as PrStatus,
            opened_at: pr.created_at,
            updated_at: pr.updated_at,
          }));
        })(),
        TIMEOUT,
      ),
    );
  }

  async listMergedPulls(
    repo: RepoRef,
    opts: { relativeTo: number; limit: number },
  ): Promise<MergedPulls> {
    // One deadline for all requests. Octokit retries 5xx and waits out rate limits by
    // itself; the signal keeps a request it delayed past the deadline from being sent.
    const signal = AbortSignal.timeout(TIMEOUT);
    const graphql = <T>(query: string, vars: Record<string, unknown>) =>
      this.octokit.graphql<T>(query, { ...vars, request: { signal } });
    return withTimeout(fetchMergedPulls(graphql, repo, opts), TIMEOUT);
  }

  async getPullRequest(repo: RepoRef, n: number): Promise<PrDetail> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          const { data: pr } = await this.octokit.rest.pulls.get({
            owner: repo.owner,
            repo: repo.name,
            pull_number: n,
          });
          const { data: files } = await this.octokit.rest.pulls.listFiles({
            owner: repo.owner,
            repo: repo.name,
            pull_number: n,
            per_page: 100,
          });
          const { data: commits } = await this.octokit.rest.pulls.listCommits({
            owner: repo.owner,
            repo: repo.name,
            pull_number: n,
            per_page: 100,
          });
          const linkedIssue = await this.resolveLinkedIssue(repo, pr.body ?? '');
          return {
            number: pr.number,
            title: pr.title,
            author: pr.user?.login ?? 'unknown',
            branch: pr.head.ref,
            base: pr.base.ref,
            head_sha: pr.head.sha,
            additions: pr.additions,
            deletions: pr.deletions,
            files_count: pr.changed_files,
            status: mapStatus(pr.state, Boolean(pr.merged_at)) as PrStatus,
            opened_at: pr.created_at,
            updated_at: pr.updated_at,
            body: pr.body,
            files: files.map((f) => ({
              path: f.filename,
              additions: f.additions,
              deletions: f.deletions,
              patch: f.patch,
            })),
            commits: commits.map((c) => ({
              sha: c.sha,
              message: c.commit.message,
              author: c.commit.author?.name ?? c.author?.login ?? 'unknown',
              committed_at: c.commit.author?.date,
            })),
            linked_issue: linkedIssue,
          };
        })(),
        TIMEOUT,
      ),
    );
  }

  /** linked issue via regex on PR body (#123 / closes #123). */
  private async resolveLinkedIssue(repo: RepoRef, body: string): Promise<IssueMeta | undefined> {
    const m = body.match(/(?:closes|fixes|resolves)?\s*#(\d+)/i);
    if (!m?.[1]) return undefined;
    try {
      return await this.getIssue(repo, Number(m[1]));
    } catch {
      return undefined;
    }
  }

  async postReview(
    repo: RepoRef,
    n: number,
    review: GitHubReviewPayload,
  ): Promise<{ id: string }> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          const res = await this.octokit.rest.pulls.createReview({
            owner: repo.owner,
            repo: repo.name,
            pull_number: n,
            body: review.body,
            event: review.event,
            comments: review.comments?.map((c) => ({
              path: c.path,
              line: c.line,
              body: c.body,
            })),
          });
          return { id: String(res.data.id) };
        })(),
        TIMEOUT,
      ),
    );
  }

  /** Shape an Octokit review-comment payload into our DTO. */
  private mapReviewComment(c: {
    id: number;
    path: string;
    line?: number | null;
    original_line?: number | null;
    side?: string | null;
    body: string;
    user: { login: string } | null;
    created_at: string;
    html_url: string;
    in_reply_to_id?: number;
  }): PrReviewComment {
    return {
      id: c.id,
      path: c.path,
      line: c.line ?? null,
      original_line: c.original_line ?? null,
      side: c.side === 'LEFT' ? 'LEFT' : 'RIGHT',
      body: c.body,
      user: c.user?.login ?? 'unknown',
      created_at: c.created_at,
      html_url: c.html_url,
      in_reply_to_id: c.in_reply_to_id ?? null,
      // GitHub drops `line` when the comment can no longer be placed on the diff.
      is_outdated: c.line == null,
    };
  }

  async listReviewComments(repo: RepoRef, n: number): Promise<PrReviewComment[]> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          const res = await this.octokit.rest.pulls.listReviewComments({
            owner: repo.owner,
            repo: repo.name,
            pull_number: n,
            per_page: 100,
          });
          return res.data.map((c) => this.mapReviewComment(c));
        })(),
        TIMEOUT,
      ),
    );
  }

  async createReviewComment(
    repo: RepoRef,
    n: number,
    input: CreateReviewCommentInput,
  ): Promise<PrReviewComment> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          if (input.inReplyTo != null) {
            const res = await this.octokit.rest.pulls.createReplyForReviewComment({
              owner: repo.owner,
              repo: repo.name,
              pull_number: n,
              comment_id: input.inReplyTo,
              body: input.body,
            });
            return this.mapReviewComment(res.data);
          }
          const res = await this.octokit.rest.pulls.createReviewComment({
            owner: repo.owner,
            repo: repo.name,
            pull_number: n,
            commit_id: input.commitId,
            path: input.path,
            line: input.line,
            side: input.side ?? 'RIGHT',
            body: input.body,
          });
          return this.mapReviewComment(res.data);
        })(),
        TIMEOUT,
      ),
    );
  }

  async openPullRequest(repo: RepoRef, payload: OpenPrPayload): Promise<{ url: string }> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          const res = await this.octokit.rest.pulls.create({
            owner: repo.owner,
            repo: repo.name,
            title: payload.title,
            head: payload.head,
            base: payload.base,
            body: payload.body,
          });
          return { url: res.data.html_url };
        })(),
        TIMEOUT,
      ),
    );
  }

  async commitFiles(
    repo: RepoRef,
    payload: CommitFilesPayload,
  ): Promise<{ branch: string; changed: boolean }> {
    const { branch, base } = payload;
    if (branch === base) {
      throw new Error(`Refusing to commit directly to the base branch "${base}"`);
    }
    return withDeadline(COMMIT_TIMEOUT, async (signal) => {
      const g = this.octokit.rest.git;
      const target = { owner: repo.owner, repo: repo.name, request: { signal } };

      const headOf = async (name: string) =>
        (await g.getRef({ ...target, ref: `heads/${name}` })).data.object.sha;
      const treeOf = async (sha: string) =>
        (await g.getCommit({ ...target, commit_sha: sha })).data.tree.sha;

      const baseSha = await headOf(base);
      const branchSha = await headOf(branch).catch((err: { status?: number }) => {
        if (err.status === 404) return null; // any other error is not "no branch"
        throw err;
      });

      // Blobs are uploaded once and used by id in both trees.
      const entries: { path: string; mode: '100644'; type: 'blob'; sha: string }[] = [];
      for (const f of payload.files) {
        const blob = await g.createBlob({ ...target, content: f.contents, encoding: 'utf-8' });
        entries.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.data.sha });
      }
      // Layered on the parent's tree, so unrelated files are kept.
      const treeOnTopOf = async (parentTree: string) =>
        (await g.createTree({ ...target, base_tree: parentTree, tree: entries })).data.sha;

      const baseTree = await treeOf(baseSha);
      const treeOnBase = await treeOnTopOf(baseTree);
      if (treeOnBase === baseTree) return { branch, changed: false };

      const onTopOfBranch = !payload.start_from_base && branchSha !== null;
      const parent = onTopOfBranch ? branchSha : baseSha;
      const tree = onTopOfBranch ? await treeOnTopOf(await treeOf(parent)) : treeOnBase;
      const commit = await g.createCommit({
        ...target,
        message: payload.message,
        tree,
        parents: [parent],
      });

      const sha = commit.data.sha;
      if (branchSha === null) {
        await g.createRef({ ...target, ref: `refs/heads/${branch}`, sha });
      } else {
        await g.updateRef({ ...target, ref: `heads/${branch}`, sha, force: !onTopOfBranch });
      }
      return { branch, changed: true };
    });
  }

  async findOpenPr(repo: RepoRef, branch: string): Promise<{ url: string; base: string } | null> {
    return withRetry(() =>
      withTimeout(
        (async () => {
          const res = await this.octokit.rest.pulls.list({
            owner: repo.owner,
            repo: repo.name,
            state: 'open',
            head: `${repo.owner}:${branch}`,
            per_page: 1,
          });
          const pr = res.data[0];
          return pr ? { url: pr.html_url, base: pr.base.ref } : null;
        })(),
        TIMEOUT,
      ),
    );
  }

  async getRepository(repo: RepoRef): Promise<{ id: number; default_branch: string }> {
    return withDeadline(TIMEOUT, (signal) => getRepository(this.octokit, repo, signal));
  }

  async actionsSecretStatus(
    repo: RepoRef,
    name: string,
  ): Promise<'ready' | 'not_set' | 'cant_check'> {
    return withDeadline(SECRET_TIMEOUT, (signal) =>
      actionsSecretStatus(this.octokit, repo, name, signal),
    ).catch(() => 'cant_check');
  }

  async listWorkflowRuns(
    repo: RepoRef,
    opts: { workflow: string; createdAfter: Date; limit: number },
  ): Promise<WorkflowRun[]> {
    return withDeadline(TIMEOUT, (signal) => listWorkflowRuns(this.octokit, repo, opts, signal));
  }

  async listRunArtifacts(repo: RepoRef, runId: number): Promise<RunArtifact[]> {
    return withDeadline(TIMEOUT, (signal) => listRunArtifacts(this.octokit, repo, runId, signal));
  }

  async downloadArtifact(repo: RepoRef, artifactId: number, maxBytes: number): Promise<Uint8Array> {
    return withDeadline(TIMEOUT, (signal) =>
      downloadArtifact(this.octokit, repo, artifactId, maxBytes, signal),
    );
  }

  async getPullRefs(
    repo: RepoRef,
    n: number,
  ): Promise<{ base_repo_id: number; head_ref: string } | null> {
    return withDeadline(TIMEOUT, (signal) => getPullRefs(this.octokit, repo, n, signal));
  }

  async getIssue(repo: RepoRef, n: number): Promise<IssueMeta> {
    const res = await withRetry(() =>
      withTimeout(
        this.octokit.rest.issues.get({ owner: repo.owner, repo: repo.name, issue_number: n }),
        TIMEOUT,
      ),
    );
    return {
      number: res.data.number,
      title: res.data.title,
      body: res.data.body,
      state: res.data.state,
    };
  }

  async getFileContent(
    repo: RepoRef,
    path: string,
    ref: string,
  ): Promise<{ content: string; size: number } | null> {
    let data: unknown;
    try {
      const res = await withRetry(() =>
        withTimeout(
          this.octokit.rest.repos.getContent({ owner: repo.owner, repo: repo.name, path, ref }),
          TIMEOUT,
        ),
      );
      data = res.data;
    } catch (err) {
      if ((err as { status?: number })?.status === 404) return null;
      throw err;
    }
    // A directory comes back as an array; symlinks/submodules have another type.
    if (Array.isArray(data) || !data || typeof data !== 'object') return null;
    const file = data as { type?: string; size?: number; content?: string; encoding?: string };
    if (file.type !== 'file') return null;
    const size = typeof file.size === 'number' ? file.size : 0;
    if (size > MAX_FILE_CONTENT_BYTES) return null;
    // Files > 1 MB come back with empty content + encoding "none"; size cap covers it,
    // but stay defensive.
    if (typeof file.content !== 'string' || (file.encoding && file.encoding !== 'base64')) {
      return null;
    }
    const content = Buffer.from(file.content, 'base64').toString('utf8');
    return { content, size: size || Buffer.byteLength(content, 'utf8') };
  }

  async currentLogin(): Promise<string> {
    const res = await withRetry(() =>
      withTimeout(this.octokit.rest.users.getAuthenticated(), TIMEOUT),
    );
    return res.data.login;
  }
}
