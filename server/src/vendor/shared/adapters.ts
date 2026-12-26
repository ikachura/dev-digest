import { z } from 'zod';
import type {
  PrMeta,
  PrDetail,
  IssueMeta,
  PrReviewComment,
} from './contracts/platform.js';

/**
 * Adapter interfaces. ALL external calls go behind these interfaces.
 * Real implementations live in `apps/api/src/adapters/*`; mock implementations
 * live alongside for tests/dev (Services depend on the interface, not the impl).
 */

// ---------- LLM ----------
export const ModelInfo = z.object({
  id: z.string(),
  provider: z.enum(['openai', 'anthropic', 'openrouter']),
  label: z.string().nullish(),
  created: z.number().int().nullish(),
  /** Pricing in USD per 1M tokens (when the provider exposes it, e.g. OpenRouter). */
  pricing: z
    .object({ promptPerM: z.number(), completionPerM: z.number() })
    .nullish(),
  /** Max context window in tokens (when the provider exposes it). */
  contextLength: z.number().int().nullish(),
});
export type ModelInfo = z.infer<typeof ModelInfo>;

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CompletionRequest {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

export interface CompletionResult {
  text: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  /** True when costUsd came from a price table, not the provider's billed amount. */
  costEstimated?: boolean;
}

/**
 * Structured-output request. `schema` is a Zod schema; `schemaName` names the
 * tool / json_schema. `maxRetries` controls reprompt-on-error.
 */
export interface StructuredRequest<T> {
  model: string;
  schema: z.ZodType<T>;
  schemaName: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  maxRetries?: number;
  /**
   * OpenRouter session id — groups related generations (e.g. all map-reduce
   * chunks of one review) into a session in the OpenRouter dashboard. Sent as
   * the `session_id` body field; ignored by providers that don't support it.
   */
  sessionId?: string;
}

export interface StructuredResult<T> {
  data: T;
  model: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  /** True when costUsd came from a price table, not the provider's billed amount. */
  costEstimated?: boolean;
  raw: string;
  attempts: number;
}

export interface LLMProvider {
  readonly id: 'openai' | 'anthropic' | 'openrouter';
  listModels(): Promise<ModelInfo[]>;
  complete(req: CompletionRequest): Promise<CompletionResult>;
  completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>>;
  embed(texts: string[]): Promise<number[][]>;
}

// ---------- Embedder ----------
export interface Embedder {
  /** OpenAI text-embedding-3-small → 1536 dims. */
  embed(texts: string[]): Promise<number[][]>;
  readonly dims: number;
}

// ---------- GitHub (Octokit REST, thin) ----------
export interface RepoRef {
  owner: string;
  name: string;
}

export interface GitHubReviewPayload {
  body: string;
  event: 'APPROVE' | 'REQUEST_CHANGES' | 'COMMENT';
  comments?: { path: string; line: number; body: string }[];
}

/** Create one standalone inline review comment (or a reply to a thread). */
export interface CreateReviewCommentInput {
  /** Head commit the comment pins to (GitHub requires commit_id). */
  commitId: string;
  path: string;
  line: number;
  side?: 'LEFT' | 'RIGHT';
  body: string;
  /** When set, post as a reply to that comment's thread instead of a new one. */
  inReplyTo?: number;
}

export interface OpenPrPayload {
  title: string;
  head: string;
  base: string;
  body: string;
}

/** A single file to write in a commit (path relative to repo root + UTF-8 text). */
export interface CommitFile {
  path: string;
  contents: string;
}

export interface CommitFilesPayload {
  /** Branch to create-or-update with the commit (e.g. "devdigest/ci"). */
  branch: string;
  /** Branch that `branch` starts from, see `start_from_base`. */
  base: string;
  /**
   * true: `branch` starts again from the latest commit of `base` (force).
   * false: the commit goes on top of `branch`, if it exists, without force.
   */
  start_from_base: boolean;
  message: string;
  files: CommitFile[];
}

/** A merged pull request with the paths it changed. */
export interface MergedPull {
  number: number;
  title: string;
  author: string;
  merged_at: string;
  files: string[];
}

export interface MergedPulls {
  /** Newest first. */
  pulls: MergedPull[];
  /** More merged pull requests exist, or some file lists were cut. */
  truncated: boolean;
  /** The `relativeTo` pull request itself. */
  current: {
    /** When it was merged or closed; null while it is open. */
    closed_at: string | null;
    files: string[];
  };
}

/** One GitHub Actions workflow run (its latest attempt). */
export interface WorkflowRun {
  id: number;
  attempt: number;
  /** "queued", "in_progress", "completed", … */
  status: string | null;
  /** Set when completed: "success", "failure", "cancelled", … */
  conclusion: string | null;
  event: string;
  /** Path of the workflow file. */
  path: string;
  head_sha: string;
  head_branch: string | null;
  repository_id: number;
  /** Differs from `repository_id` for a fork; null when the fork is gone. */
  head_repository_id: number | null;
  /** Null when GitHub names no pull request of this repository, or several. */
  pr_number: number | null;
  /** Start of the latest attempt. */
  started_at: string;
}

export interface RunArtifact {
  id: number;
  name: string;
  /** Bytes of the zip. */
  size: number;
  expired: boolean;
}

/** Thrown by `downloadArtifact` when the zip is larger than the caller allows. */
export class ArtifactTooLargeError extends Error {
  constructor(maxBytes: number) {
    super(`The artifact is larger than ${maxBytes} bytes`);
    this.name = 'ArtifactTooLargeError';
  }
}

export interface GitHubClient {
  listPullRequests(repo: RepoRef): Promise<PrMeta[]>;
  /**
   * The `limit` (max 100) most recently opened merged pull requests with their changed
   * paths, plus the paths of `relativeTo` to compare them with.
   */
  listMergedPulls(
    repo: RepoRef,
    opts: { relativeTo: number; limit: number },
  ): Promise<MergedPulls>;
  getPullRequest(repo: RepoRef, n: number): Promise<PrDetail>;
  postReview(repo: RepoRef, n: number, review: GitHubReviewPayload): Promise<{ id: string }>;
  /** List inline review comments on a PR (for the "Files changed" tab). */
  listReviewComments(repo: RepoRef, n: number): Promise<PrReviewComment[]>;
  /** Create one inline review comment (or reply) on a PR; returns the new comment. */
  createReviewComment(
    repo: RepoRef,
    n: number,
    input: CreateReviewCommentInput,
  ): Promise<PrReviewComment>;
  openPullRequest(repo: RepoRef, payload: OpenPrPayload): Promise<{ url: string }>;
  /**
   * Commit `files` onto `branch` as ONE commit (Git Data API: blobs → tree →
   * commit → ref), see `start_from_base`. When the commit it would go on top of
   * already has the same files, nothing is committed and `changed` is false. Refuses `branch` = `base`.
   */
  commitFiles(
    repo: RepoRef,
    payload: CommitFilesPayload,
  ): Promise<{ branch: string; changed: boolean }>;
  /** The open PR whose head is `branch`, if any, and the branch it goes to. */
  findOpenPr(repo: RepoRef, branch: string): Promise<{ url: string; base: string } | null>;
  /** GitHub's numeric id (it survives a rename) and the current default branch. */
  getRepository(repo: RepoRef): Promise<{ id: number; default_branch: string }>;
  /**
   * Is the Actions secret `name` available to the repository, its own or the
   * organization's? Reads names only, never throws.
   */
  actionsSecretStatus(repo: RepoRef, name: string): Promise<'ready' | 'not_set' | 'cant_check'>;
  /** Runs of one workflow file, newest first, `limit` ≤ 100; [] when there is no such workflow. */
  listWorkflowRuns(
    repo: RepoRef,
    opts: { workflow: string; createdAfter: Date; limit: number },
  ): Promise<WorkflowRun[]>;
  /** Artifacts of all attempts of a run. */
  listRunArtifacts(repo: RepoRef, runId: number): Promise<RunArtifact[]>;
  /** The artifact's zip. Reading stops with `ArtifactTooLargeError` above `maxBytes`. */
  downloadArtifact(repo: RepoRef, artifactId: number, maxBytes: number): Promise<Uint8Array>;
  /** Repository a PR goes to and its head branch; null when there is no such PR. */
  getPullRefs(
    repo: RepoRef,
    n: number,
  ): Promise<{ base_repo_id: number; head_ref: string } | null>;
  getIssue(repo: RepoRef, n: number): Promise<IssueMeta>;
  /**
   * Read one file's text at `ref` (sha/branch) via the contents API, base64-decoded
   * as UTF-8. Returns `null` when the path does not exist (404), is not a regular
   * file (directory, symlink, submodule), or exceeds 256 KB. Other errors throw.
   */
  getFileContent(
    repo: RepoRef,
    path: string,
    ref: string,
  ): Promise<{ content: string; size: number } | null>;
  /** GET /user — for "posting as @user". */
  currentLogin(): Promise<string>;
}

// ---------- Git (simple-git, heavy) ----------
export interface CloneOptions {
  depth?: number;
  branch?: string;
}

export interface DiffHunk {
  file: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  /** Lines present in the *new* file covered by this hunk (for grounding). */
  newLineNumbers: number[];
}

export interface UnifiedDiff {
  raw: string;
  files: { path: string; additions: number; deletions: number; hunks: DiffHunk[] }[];
}

export interface BlameLine {
  line: number;
  sha: string;
  author: string;
  date: string;
  summary: string;
}

export interface GitCommit {
  sha: string;
  message: string;
  author: string;
  date: string;
}

export interface GitClient {
  clone(repo: RepoRef, url: string, opts?: CloneOptions): Promise<{ path: string }>;
  fetchPullHead(repo: RepoRef, n: number): Promise<void>;
  /**
   * Resync an already-cloned repo to the tip of `branch`: fetch from origin and
   * advance the local working tree to `origin/<branch>`. Unlike `clone`'s bare
   * `fetch` (which only moves remote-tracking refs), this moves local HEAD so a
   * subsequent index reflects the latest code. Returns the new HEAD sha.
   */
  sync(repo: RepoRef, branch: string): Promise<{ head: string }>;
  currentHead(repo: RepoRef): Promise<string>;
  diff(repo: RepoRef, base: string, head: string): Promise<UnifiedDiff>;
  /**
   * Names of files changed between two commits (`git diff --name-only base..head`).
   * Two-dot form is intentional — we want files reachable from `head` but not `base`,
   * matching the incremental indexer's "what moved since last_indexed_sha?" semantics.
   * Returns an empty array when the two refs resolve to the same commit.
   */
  diffNameOnly(repo: RepoRef, base: string, head: string): Promise<string[]>;
  blame(repo: RepoRef, path: string): Promise<BlameLine[]>;
  log(repo: RepoRef, path?: string): Promise<GitCommit[]>;
  readFile(repo: RepoRef, path: string): Promise<string>;
  clonePathFor(repo: RepoRef): string;
}

// ---------- CodeIndex (ripgrep + tree-sitter) ----------
export interface CodeMatch {
  path: string;
  line: number;
  text: string;
}

export interface CodeSymbol {
  path: string;
  name: string;
  kind: string;
  line: number;
}

export interface CodeReference {
  fromPath: string;
  toSymbol: string;
  line: number;
}

export interface CodeIndex {
  grep(repo: RepoRef, pattern: string): Promise<CodeMatch[]>;
  symbols(repo: RepoRef): Promise<CodeSymbol[]>;
  references(repo: RepoRef, symbol: string): Promise<CodeReference[]>;
}

// ---------- Auth (pluggable; MVP = LocalNoAuthProvider) ----------
export interface AuthUser {
  id: string;
  email: string;
  name: string;
}

export interface AuthWorkspace {
  id: string;
  name: string;
}

export interface AuthProvider {
  currentUser(req: unknown): Promise<AuthUser>;
  currentWorkspace(req: unknown): Promise<AuthWorkspace>;
}

// ---------- Secrets (pluggable; MVP = LocalSecretsProvider) ----------
export type SecretKey =
  | 'OPENAI_API_KEY'
  | 'ANTHROPIC_API_KEY'
  | 'GITHUB_TOKEN'
  | 'DATABASE_URL'
  | (string & {});

export interface SecretsProvider {
  get(key: SecretKey): Promise<string | undefined>;
  /**
   * Persist a secret (BYO key entered via the UI). Optional — read-only
   * providers (e.g. the env-only MVP backend) may omit it.
   */
  set?(key: SecretKey, value: string): Promise<void>;
}
