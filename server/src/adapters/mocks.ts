import type { z } from 'zod';
import type {
  LLMProvider,
  ModelInfo,
  CompletionRequest,
  CompletionResult,
  StructuredRequest,
  StructuredResult,
  Embedder,
  GitHubClient,
  MergedPulls,
  RepoRef,
  PrMeta,
  PrDetail,
  GitHubReviewPayload,
  CreateReviewCommentInput,
  PrReviewComment,
  OpenPrPayload,
  CommitFilesPayload,
  IssueMeta,
  GitClient,
  CloneOptions,
  UnifiedDiff,
  BlameLine,
  GitCommit,
  CodeIndex,
  CodeMatch,
  CodeSymbol,
  CodeReference,
  AuthProvider,
  AuthUser,
  AuthWorkspace,
  SecretsProvider,
  SecretKey,
  RunArtifact,
  WorkflowRun,
} from '@devdigest/shared';
import { ArtifactTooLargeError } from '@devdigest/shared';
import { parseUnifiedDiff } from './git/diff-parser.js';

/**
 * Deterministic MOCK adapters for tests/dev — NO real network. Each mirrors the
 * adapter interface. The mock LLM returns a caller-supplied fixture (or a default)
 * for completeStructured, so review/grounding flows can be tested end-to-end.
 */

// ---------- Mock LLM ----------
export interface MockLLMOptions {
  models?: ModelInfo[];
  /** Fixture returned by completeStructured (validated against the schema). */
  structured?: unknown;
  /**
   * Per-schemaName fixtures for multi-call flows (e.g. the conventions 2-step
   * dialogue: 'ConventionFileSelection' then 'ConventionExtraction'). Looked up
   * by req.schemaName; falls back to `structured` when no entry matches.
   */
  structuredBySchema?: Record<string, unknown>;
  completionText?: string;
  embedding?: number[];
}

export class MockLLMProvider implements LLMProvider {
  readonly id: 'openai' | 'anthropic';
  public calls: { method: string; req: unknown }[] = [];

  constructor(
    id: 'openai' | 'anthropic' = 'openai',
    private opts: MockLLMOptions = {},
  ) {
    this.id = id;
  }

  async listModels(): Promise<ModelInfo[]> {
    this.calls.push({ method: 'listModels', req: null });
    return (
      this.opts.models ?? [
        { id: 'gpt-4.1', provider: this.id === 'anthropic' ? 'anthropic' : 'openai' },
      ]
    );
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    this.calls.push({ method: 'complete', req });
    return {
      text: this.opts.completionText ?? 'mock completion',
      model: req.model,
      tokensIn: 100,
      tokensOut: 50,
      costUsd: 0.001,
    };
  }

  async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls.push({ method: 'completeStructured', req });
    const fixture = this.opts.structuredBySchema?.[req.schemaName] ?? this.opts.structured ?? {};
    const parsed = (req.schema as z.ZodType<T>).safeParse(fixture);
    if (!parsed.success) {
      throw new Error(`MockLLMProvider fixture failed schema: ${parsed.error.message}`);
    }
    return {
      data: parsed.data,
      model: req.model,
      tokensIn: 100,
      tokensOut: 50,
      costUsd: 0.001,
      raw: JSON.stringify(fixture),
      attempts: 1,
    };
  }

  async embed(texts: string[]): Promise<number[][]> {
    this.calls.push({ method: 'embed', req: texts });
    return texts.map(() => this.opts.embedding ?? new Array(1536).fill(0));
  }
}

// ---------- Mock Embedder ----------
export class MockEmbedder implements Embedder {
  readonly dims = 1536;
  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((_, i) => new Array(1536).fill(0).map((_, j) => (i + j) % 2));
  }
}

// ---------- Mock GitHub ----------
/** What a mocked method returns: a value, an Error to throw, or a function of its arguments. */
export type MockAnswer<A extends unknown[], T> = T | Error | ((...args: A) => T | Error | Promise<T>);

export interface MockGitHubOptions {
  pulls?: PrMeta[];
  detail?: Partial<PrDetail>;
  login?: string;
  /** Existing inline review comments returned by listReviewComments. */
  comments?: PrReviewComment[];
  /** Returned by listMergedPulls; an Error is thrown. */
  mergedPulls?: MergedPulls | Error;
  /** Files served by getFileContent (path → content); a missing path returns null. */
  files?: Record<string, string>;
  openPr?: MockAnswer<[RepoRef, OpenPrPayload], { url: string }>;
  commit?: MockAnswer<[RepoRef, CommitFilesPayload], { branch: string; changed: boolean }>;
  /** Default: the PR opened through this mock from that branch, if any. */
  foundPr?: MockAnswer<[RepoRef, string], { url: string; base: string } | null>;
  repository?: MockAnswer<[RepoRef], { id: number; default_branch: string }>;
  secretStatus?: MockAnswer<[RepoRef, string], 'ready' | 'not_set' | 'cant_check'>;
  workflowRuns?: MockAnswer<
    [RepoRef, { workflow: string; createdAfter: Date; limit: number }],
    WorkflowRun[]
  >;
  runArtifacts?: MockAnswer<[RepoRef, number], RunArtifact[]>;
  /** The zip; larger than the caller's limit → ArtifactTooLargeError. */
  artifactZip?: MockAnswer<[RepoRef, number, number], Uint8Array>;
  pullRefs?: MockAnswer<[RepoRef, number], { base_repo_id: number; head_ref: string } | null>;
}

export class MockGitHubClient implements GitHubClient {
  public posted: { n: number; review: GitHubReviewPayload }[] = [];
  public openedPrs: OpenPrPayload[] = [];
  public committed: CommitFilesPayload[] = [];
  public createdComments: CreateReviewCommentInput[] = [];

  /** Calls of the methods used by Export to CI, in order. */
  public calls: { method: string; args: unknown[] }[] = [];

  constructor(private opts: MockGitHubOptions = {}) {}

  /** Record the call and give the configured answer, or `fallback` when there is none. */
  private async answer<A extends unknown[], T>(
    method: string,
    args: A,
    configured: MockAnswer<A, T> | undefined,
    fallback: T,
  ): Promise<T> {
    this.calls.push({ method, args });
    if (configured === undefined) return fallback;
    const res =
      typeof configured === 'function'
        ? await (configured as (...a: A) => T | Error | Promise<T>)(...args)
        : configured;
    if (res instanceof Error) throw res;
    return res as T;
  }

  async listPullRequests(_repo: RepoRef): Promise<PrMeta[]> {
    return (
      this.opts.pulls ?? [
        {
          number: 482,
          title: 'Add rate limiting to public API endpoints',
          author: 'marisa.koch',
          branch: 'feat/rate-limit-public',
          base: 'main',
          head_sha: 'a1b2c3d4',
          additions: 247,
          deletions: 38,
          files_count: 9,
          status: 'open',
          opened_at: '2026-06-01T00:00:00Z',
          updated_at: '2026-06-01T03:00:00Z',
        },
      ]
    );
  }

  async listMergedPulls(): Promise<MergedPulls> {
    const res = this.opts.mergedPulls ?? {
      pulls: [],
      truncated: false,
      current: { closed_at: null, files: [] },
    };
    if (res instanceof Error) throw res;
    return res;
  }

  async getPullRequest(_repo: RepoRef, n: number): Promise<PrDetail> {
    const base: PrDetail = {
      number: n,
      title: 'Add rate limiting to public API endpoints',
      author: 'marisa.koch',
      branch: 'feat/rate-limit-public',
      base: 'main',
      head_sha: 'a1b2c3d4',
      additions: 247,
      deletions: 38,
      files_count: 9,
      status: 'open',
      body: 'Add rate limiting. Closes #471.',
      files: [
        {
          path: 'src/config.ts',
          additions: 4,
          deletions: 0,
          patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,',
        },
      ],
      commits: [
        { sha: 'a1b2c3d4', message: 'Add limiter', author: 'marisa.koch', committed_at: null },
      ],
      linked_issue: null,
    };
    return { ...base, ...this.opts.detail };
  }

  async postReview(_repo: RepoRef, n: number, review: GitHubReviewPayload): Promise<{ id: string }> {
    this.posted.push({ n, review });
    return { id: `mock-review-${n}` };
  }

  async listReviewComments(_repo: RepoRef, _n: number): Promise<PrReviewComment[]> {
    return this.opts.comments ?? [];
  }

  async createReviewComment(
    _repo: RepoRef,
    _n: number,
    input: CreateReviewCommentInput,
  ): Promise<PrReviewComment> {
    this.createdComments.push(input);
    return {
      id: this.createdComments.length,
      path: input.path,
      line: input.line,
      original_line: input.line,
      side: input.side ?? 'RIGHT',
      body: input.body,
      user: this.opts.login ?? 'mock-user',
      created_at: '2026-06-01T00:00:00Z',
      html_url: `https://github.com/mock/mock/pull/1#discussion_r${this.createdComments.length}`,
      in_reply_to_id: input.inReplyTo ?? null,
      is_outdated: false,
    };
  }

  async openPullRequest(repo: RepoRef, payload: OpenPrPayload): Promise<{ url: string }> {
    const res = await this.answer('openPullRequest', [repo, payload], this.opts.openPr, {
      url: 'https://github.com/mock/mock/pull/1',
    });
    this.openedPrs.push(payload);
    return res;
  }

  async commitFiles(
    repo: RepoRef,
    payload: CommitFilesPayload,
  ): Promise<{ branch: string; changed: boolean }> {
    const res = await this.answer('commitFiles', [repo, payload], this.opts.commit, {
      branch: payload.branch,
      changed: true,
    });
    this.committed.push(payload);
    return res;
  }

  async findOpenPr(repo: RepoRef, branch: string): Promise<{ url: string; base: string } | null> {
    const pr = this.openedPrs.find((p) => p.head === branch);
    return this.answer(
      'findOpenPr',
      [repo, branch],
      this.opts.foundPr,
      pr ? { url: 'https://github.com/mock/mock/pull/1', base: pr.base } : null,
    );
  }

  async getRepository(repo: RepoRef): Promise<{ id: number; default_branch: string }> {
    return this.answer('getRepository', [repo], this.opts.repository, {
      id: 1,
      default_branch: 'main',
    });
  }

  async actionsSecretStatus(
    repo: RepoRef,
    name: string,
  ): Promise<'ready' | 'not_set' | 'cant_check'> {
    return this.answer('actionsSecretStatus', [repo, name], this.opts.secretStatus, 'not_set');
  }

  async listWorkflowRuns(
    repo: RepoRef,
    opts: { workflow: string; createdAfter: Date; limit: number },
  ): Promise<WorkflowRun[]> {
    return this.answer('listWorkflowRuns', [repo, opts], this.opts.workflowRuns, []);
  }

  async listRunArtifacts(repo: RepoRef, runId: number): Promise<RunArtifact[]> {
    return this.answer('listRunArtifacts', [repo, runId], this.opts.runArtifacts, []);
  }

  async downloadArtifact(repo: RepoRef, artifactId: number, maxBytes: number): Promise<Uint8Array> {
    const zip = await this.answer(
      'downloadArtifact',
      [repo, artifactId, maxBytes],
      this.opts.artifactZip,
      new Uint8Array(),
    );
    if (zip.byteLength > maxBytes) throw new ArtifactTooLargeError(maxBytes);
    return zip;
  }

  async getPullRefs(
    repo: RepoRef,
    n: number,
  ): Promise<{ base_repo_id: number; head_ref: string } | null> {
    return this.answer('getPullRefs', [repo, n], this.opts.pullRefs, null);
  }

  async getIssue(_repo: RepoRef, n: number): Promise<IssueMeta> {
    return { number: n, title: `Issue #${n}`, body: 'mock issue', state: 'open' };
  }

  async getFileContent(
    _repo: RepoRef,
    path: string,
    _ref: string,
  ): Promise<{ content: string; size: number } | null> {
    const content = this.opts.files?.[path];
    if (content === undefined) return null;
    return { content, size: Buffer.byteLength(content, 'utf8') };
  }

  async currentLogin(): Promise<string> {
    return this.opts.login ?? 'mock-user';
  }
}

// ---------- Mock Git ----------
export interface MockGitOptions {
  diff?: string;
  files?: Record<string, string>;
  /** Name-only diff result (drives the incremental indexer's "changed files since X" path). */
  diffNameOnly?: string[];
  /** Override `currentHead()` so tests can simulate "sha unchanged since last index". */
  head?: string;
  /** Head `currentHead()` returns AFTER `sync()` runs — simulates fetch+reset advancing HEAD. */
  syncedHead?: string;
}

export class MockGitClient implements GitClient {
  public cloned: { repo: RepoRef; url: string }[] = [];
  public syncs: { repo: RepoRef; branch: string }[] = [];
  private syncedHead?: string;

  constructor(private opts: MockGitOptions = {}) {}

  clonePathFor(repo: RepoRef): string {
    return `/mock/clones/${repo.owner}/${repo.name}`;
  }
  async clone(repo: RepoRef, url: string, _opts?: CloneOptions): Promise<{ path: string }> {
    this.cloned.push({ repo, url });
    return { path: this.clonePathFor(repo) };
  }
  async fetchPullHead(): Promise<void> {}
  async sync(repo: RepoRef, branch: string): Promise<{ head: string }> {
    this.syncs.push({ repo, branch });
    // After a sync, HEAD advances to syncedHead (or stays at head if unset).
    this.syncedHead = this.opts.syncedHead ?? this.opts.head ?? 'a1b2c3d4';
    return { head: this.syncedHead };
  }
  async currentHead(): Promise<string> {
    return this.syncedHead ?? this.opts.head ?? 'a1b2c3d4';
  }
  async diffNameOnly(): Promise<string[]> {
    return this.opts.diffNameOnly ?? [];
  }
  async diff(): Promise<UnifiedDiff> {
    const raw =
      this.opts.diff ??
      'diff --git a/src/config.ts b/src/config.ts\n--- a/src/config.ts\n+++ b/src/config.ts\n@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,';
    return parseUnifiedDiff(raw);
  }
  async blame(): Promise<BlameLine[]> {
    return [{ line: 1, sha: 'a1b2c3d4', author: 'marisa.koch', date: '2026-06-01', summary: 'init' }];
  }
  async log(): Promise<GitCommit[]> {
    return [{ sha: 'a1b2c3d4', message: 'init', author: 'marisa.koch', date: '2026-06-01' }];
  }
  async readFile(_repo: RepoRef, path: string): Promise<string> {
    return this.opts.files?.[path] ?? '';
  }
}

// ---------- Mock CodeIndex ----------
export class MockCodeIndex implements CodeIndex {
  async grep(_repo: RepoRef, pattern: string): Promise<CodeMatch[]> {
    return [{ path: 'src/config.ts', line: 12, text: `match for ${pattern}` }];
  }
  async symbols(): Promise<CodeSymbol[]> {
    return [{ path: 'src/middleware/ratelimit.ts', name: 'rateLimit', kind: 'function', line: 25 }];
  }
  async references(_repo: RepoRef, symbol: string): Promise<CodeReference[]> {
    return [{ fromPath: 'src/api/public/index.ts', toSymbol: symbol, line: 23 }];
  }
}

// ---------- Mock Auth / Secrets ----------
export class MockAuthProvider implements AuthProvider {
  constructor(
    private user: AuthUser = { id: 'u1', email: 'you@local', name: 'You' },
    private workspace: AuthWorkspace = { id: 'w1', name: 'default' },
  ) {}
  async currentUser(): Promise<AuthUser> {
    return this.user;
  }
  async currentWorkspace(): Promise<AuthWorkspace> {
    return this.workspace;
  }
}

export class MockSecretsProvider implements SecretsProvider {
  constructor(private secrets: Partial<Record<string, string>> = {}) {}
  async get(key: SecretKey): Promise<string | undefined> {
    return this.secrets[key as string];
  }
}
