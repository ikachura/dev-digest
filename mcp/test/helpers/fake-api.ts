/**
 * A fake DevDigest API: in-memory state with the real REST shapes, served
 * either as an injected `fetch` or over a loopback socket, plus a request log.
 */
import { createServer as createHttpServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type {
  Agent,
  BlastRadius,
  ConventionCandidate,
  FindingRecord,
  PrDetail,
  PrMeta,
  Repo,
  ReviewRecord,
  RunSummary,
} from '@devdigest/shared';
import { createApiClient } from '../../src/api-client.js';
import type { Config } from '../../src/config.js';
import { createServer } from '../../src/tools.js';

export const BASE_URL = 'http://127.0.0.1:3001';
export const REPO = 'acme/payments-api';
export const PR_NUMBER = 482;
export const PR_ID = '11111111-1111-4111-8111-111111111111';
export const REPO_ID = '22222222-2222-4222-8222-222222222222';
export const AGENT_ID = '33333333-3333-4333-8333-333333333333';
export const OTHER_AGENT_ID = '44444444-4444-4444-8444-444444444444';
export const DISABLED_AGENT_ID = '55555555-5555-4555-8555-555555555555';

/** Must never reach a tool result. */
export const SECRET_PROMPT = 'MARKER-SYSTEM-PROMPT';
export const SECRET_SNIPPET = 'MARKER-EVIDENCE-SNIPPET';
export const SECRET_PATCH = 'MARKER-PATCH';

export const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export function agent(over: Partial<Agent> = {}): Agent {
  return {
    id: AGENT_ID,
    name: 'Security Reviewer',
    description: 'Looks for vulnerabilities',
    provider: 'openrouter',
    model: 'vendor/model-a',
    system_prompt: `${SECRET_PROMPT} you are a reviewer`,
    output_schema: null,
    enabled: true,
    version: 1,
    strategy: 'single-pass',
    ci_fail_on: 'critical',
    repo_intel: true,
    skill_count: 2,
    ...over,
  };
}

export function repo(over: Partial<Repo> = {}): Repo {
  return {
    id: REPO_ID,
    workspace_id: uuid(900),
    owner: 'acme',
    name: 'payments-api',
    full_name: REPO,
    default_branch: 'main',
    clone_path: null,
    last_polled_at: null,
    created_by: null,
    ...over,
  };
}

export function pull(over: Partial<PrMeta> = {}): PrMeta {
  return {
    id: PR_ID,
    number: PR_NUMBER,
    title: 'Add refunds',
    author: 'dev',
    branch: 'feat/refunds',
    base: 'main',
    head_sha: 'abc123',
    additions: 10,
    deletions: 2,
    files_count: 1,
    status: 'needs_review',
    ...over,
  };
}

export function prDetail(over: Partial<PrDetail> = {}): PrDetail {
  return {
    ...pull(),
    body: 'Refunds',
    files: [{ path: 'src/config.ts', additions: 10, deletions: 2, patch: SECRET_PATCH }],
    commits: [{ sha: 'abc123', message: 'refunds', author: 'dev' }],
    linked_issue: null,
    ...over,
  };
}

export function finding(over: Partial<FindingRecord> = {}): FindingRecord {
  return {
    id: uuid(700),
    review_id: uuid(600),
    severity: 'WARNING',
    category: 'bug',
    title: 'Unchecked amount',
    file: 'src/config.ts',
    start_line: 12,
    end_line: 14,
    rationale: 'The amount is not validated.',
    suggestion: 'Validate it.',
    confidence: 0.8,
    kind: 'finding',
    accepted_at: null,
    dismissed_at: null,
    ...over,
  };
}

export function review(over: Partial<ReviewRecord> = {}): ReviewRecord {
  return {
    id: uuid(600),
    pr_id: PR_ID,
    agent_id: AGENT_ID,
    run_id: uuid(1),
    agent_name: 'Security Reviewer',
    kind: 'review',
    verdict: 'request_changes',
    summary: 'One problem.',
    score: 55,
    model: 'vendor/model-a',
    grounding: '1/1 passed',
    created_at: '2026-12-01T10:00:00.000Z',
    findings: [finding()],
    ...over,
  };
}

export function run(over: Partial<RunSummary> = {}): RunSummary {
  return {
    run_id: uuid(1),
    agent_id: AGENT_ID,
    agent_name: 'Security Reviewer',
    provider: 'openrouter',
    model: 'vendor/model-a',
    status: 'done',
    error: null,
    duration_ms: 37_600,
    tokens_in: 1000,
    tokens_out: 100,
    cost_usd: 0.0004,
    cost_estimated: false,
    findings_count: 1,
    grounding: '1/1 passed',
    ran_at: '2026-12-01T09:59:00.000Z',
    score: 55,
    blockers: 1,
    ...over,
  };
}

export function convention(over: Partial<ConventionCandidate> = {}): ConventionCandidate {
  return {
    id: uuid(800),
    rule: 'Use named exports',
    evidence_path: 'src/a.ts',
    evidence_snippet: `${SECRET_SNIPPET} export const a = 1;`,
    confidence: 0.9,
    accepted: true,
    status: 'accepted',
    evidence_start_line: 10,
    evidence_end_line: 10,
    created_at: '2026-12-01T00:00:00.000Z',
    ...over,
  };
}

/** The example of specs/hw04-blast-radius.md. */
export function blast(over: Partial<BlastRadius> = {}): BlastRadius {
  const file = 'src/middleware/ratelimit.ts';
  return {
    changed_symbols: [
      { name: 'rateLimit', file, kind: 'function' },
      { name: 'buildKey', file, kind: 'function' },
      { name: 'RateLimitOptions', file, kind: 'interface' },
    ],
    downstream: [
      {
        symbol: 'rateLimit',
        callers: [
          { name: 'publicRouter', file: 'src/api/public/index.ts', line: 23 },
          { name: 'usersRouter', file: 'src/api/users.ts', line: 14 },
        ],
        callers_total: 2,
        endpoints_affected: ['GET /public/status', 'GET /users'],
        crons_affected: [],
      },
      {
        symbol: 'buildKey',
        callers: [{ name: 'cleanup', file: 'src/jobs/cleanup.ts', line: 31 }],
        callers_total: 1,
        endpoints_affected: [],
        crons_affected: ['0 3 * * *'],
      },
    ],
    summary: '3 symbols changed, 3 callers, 2 endpoints, 1 cron.',
    changed_files: 4,
    totals: { symbols: 3, callers: 3, endpoints: 2, crons: 1 },
    file_facts: [],
    degraded: false,
    reason: null,
    indexed_sha: '720e62c0000000000000000000000000000000aa',
    ...over,
  };
}

/** What the API answers without a usable index. */
export function blastWithoutIndex(reason: BlastRadius['reason']): BlastRadius {
  return blast({
    changed_symbols: [],
    downstream: [],
    summary: 'Impact is unknown: the repository index is not available.',
    totals: null,
    degraded: true,
    reason,
    indexed_sha: null,
  });
}

export type Reply =
  | { status?: number; body?: unknown; raw?: string; headers?: Record<string, string> }
  /** Nothing listens. */
  | 'refused'
  /** The connection drops after the request was sent. */
  | 'reset'
  /** No answer until the request is aborted. */
  | 'hang';

export interface LoggedRequest {
  method: string;
  path: string;
  body: unknown;
  headers: IncomingHttpHeaders | Record<string, string>;
}

type Override = () => Reply | undefined | Promise<Reply | undefined>;

export const apiError = (status: number, message: string, headers?: Record<string, string>): Reply => ({
  status,
  body: { error: { code: 'x', message } },
  ...(headers ? { headers } : {}),
});

export class FakeApi {
  agents: Agent[] = [
    agent(),
    agent({ id: OTHER_AGENT_ID, name: 'Style Reviewer' }),
    agent({ id: DISABLED_AGENT_ID, name: 'Sleeping Reviewer', enabled: false }),
  ];
  repos: Repo[] = [repo()];
  pulls: PrMeta[] = [pull()];
  detail: PrDetail = prDetail();
  runs: RunSummary[] = [];
  reviews: ReviewRecord[] = [];
  conventions: { items: ConventionCandidate[]; last_scan_at: string | null } = {
    items: [],
    last_scan_at: null,
  };
  blast: BlastRadius = blast();
  /** What a started run turns into on the first look at the runs; null keeps it running. */
  outcome: { status: 'done' | 'failed' | 'cancelled'; error?: string | null } | null = {
    status: 'done',
  };
  readonly log: LoggedRequest[] = [];
  private readonly overrides = new Map<string, Override>();
  private started = new Set<string>();
  private nextRun = 100;

  /** Replace the answer of `"METHOD /path"`; returning undefined falls through. */
  override(key: string, fn: Override): void {
    this.overrides.set(key, fn);
  }

  /** Answer the next requests of `key` with these replies, then behave normally. */
  queue(key: string, ...replies: Reply[]): void {
    this.override(key, () => replies.shift());
  }

  count(key: string): number {
    return this.log.filter((r) => `${r.method} ${r.path}` === key).length;
  }

  get posts(): LoggedRequest[] {
    return this.log.filter((r) => r.method === 'POST');
  }

  private async handle(req: LoggedRequest): Promise<Reply> {
    this.log.push(req);
    const custom = await this.overrides.get(`${req.method} ${req.path}`)?.();
    return custom ?? this.route(req);
  }

  private route({ method, path, body }: LoggedRequest): Reply {
    if (method === 'GET' && path === '/agents') return { body: this.agents };
    if (method === 'GET' && path === '/repos') return { body: this.repos };
    let m = /^\/repos\/([^/]+)\/(pulls|conventions)$/.exec(path);
    if (m) return { body: m[2] === 'pulls' ? this.pulls : this.conventions };
    m = /^\/pulls\/([^/]+)(\/.*)?$/.exec(path);
    if (m) {
      const prId = m[1]!;
      const rest = m[2] ?? '';
      if (method === 'POST' && rest === '/review') return this.start(prId, body);
      if (rest === '') return { body: this.detail };
      if (rest === '/runs') {
        this.finishStarted();
        return { body: this.runs };
      }
      if (rest === '/runs/active') return { body: this.runs.filter((r) => r.status === 'running') };
      if (rest === '/reviews') return { body: this.reviews };
      if (rest === '/blast') return { body: this.blast };
    }
    return apiError(404, 'Route not found');
  }

  private start(prId: string, body: unknown): Reply {
    const { agentId } = body as { agentId: string };
    const name = this.agents.find((a) => a.id === agentId)?.name ?? 'unknown';
    const runId = uuid(this.nextRun++);
    this.started.add(runId);
    this.runs.unshift(
      run({ run_id: runId, agent_id: agentId, agent_name: name, status: 'running', blockers: null }),
    );
    return { body: { pr_id: prId, runs: [{ run_id: runId, agent_id: agentId, agent_name: name }], reviews: [] } };
  }

  private finishStarted(): void {
    const outcome = this.outcome;
    if (!outcome) return;
    for (const r of this.runs) {
      if (!this.started.delete(r.run_id)) continue;
      r.status = outcome.status;
      r.error = outcome.error ?? null;
      if (outcome.status !== 'done') continue;
      r.blockers = 1;
      this.reviews.unshift(
        review({ run_id: r.run_id, agent_id: r.agent_id, agent_name: r.agent_name }),
      );
    }
  }

  readonly fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const signal = init?.signal ?? undefined;
    const reply = await this.handle({
      method: init?.method ?? 'GET',
      path: url.pathname,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      headers: (init?.headers ?? {}) as Record<string, string>,
    });
    if (reply === 'refused') {
      throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } });
    }
    if (reply === 'reset') throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } });
    if (reply === 'hang') {
      return new Promise<Response>((_, reject) => {
        if (signal?.aborted) return reject(signal.reason as Error);
        signal?.addEventListener('abort', () => reject(signal.reason as Error), { once: true });
      });
    }
    return new Response(reply.raw ?? JSON.stringify(reply.body), {
      status: reply.status ?? 200,
      headers: reply.headers,
    });
  };

  /** The same API on a real loopback socket. */
  async listen(): Promise<{ url: string; close: () => Promise<void> }> {
    const server = createHttpServer((req, res) => {
      let data = '';
      req.on('data', (chunk) => (data += chunk));
      req.on('end', () => {
        void this.handle({
          method: req.method ?? 'GET',
          path: req.url ?? '/',
          body: data ? JSON.parse(data) : undefined,
          headers: req.headers,
        }).then((reply) => {
          if (reply === 'hang') return;
          if (reply === 'refused' || reply === 'reset') return void req.socket.destroy();
          res.writeHead(reply.status ?? 200, { 'content-type': 'application/json', ...reply.headers });
          res.end(reply.raw ?? JSON.stringify(reply.body));
        });
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    return {
      url: `http://127.0.0.1:${port}`,
      close: () =>
        new Promise<void>((resolve) => {
          server.closeAllConnections();
          server.close(() => resolve());
        }),
    };
  }
}

/** Let queued messages and promise chains run. */
export async function settle(turns = 10): Promise<void> {
  for (let i = 0; i < turns; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

/** `sleep` moves `now` forward by the asked time, so no test really waits. */
export function fakeClock() {
  let time = 0;
  const sleeps: number[] = [];
  return {
    sleeps,
    now: () => time,
    sleep: async (ms: number, signal?: AbortSignal): Promise<void> => {
      signal?.throwIfAborted();
      sleeps.push(ms);
      // A wait loop that ignores its deadline must fail the test, not spin.
      if (sleeps.length > 1000) throw new Error('runaway wait loop');
      time += ms;
      await settle(1);
    },
  };
}

export interface ToolOutcome {
  isError: boolean;
  text: string;
  /** Parsed text; null when it is not JSON (SDK argument errors). */
  json: any;
}

export interface CallOptions {
  signal?: AbortSignal;
  onprogress?: (p: { progress: number; message?: string }) => void;
}

/** An SDK client talking to `createServer` in memory, backed by the fake API. */
export async function connect(fake: FakeApi, config: Partial<Config> = {}) {
  const clock = fakeClock();
  const server = createServer({
    api: createApiClient({ baseUrl: BASE_URL, fetch: fake.fetch }),
    config: { apiUrl: BASE_URL, runTimeoutMs: 600_000, maxRuns: 10, ...config },
    sleep: clock.sleep,
    now: clock.now,
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  /** Every notification method the server sent. */
  const notifications: string[] = [];
  const send = serverSide.send.bind(serverSide);
  serverSide.send = (message, options) => {
    if ('method' in message) notifications.push(message.method);
    return send(message, options);
  };
  const client = new Client({ name: 'test', version: '0' });
  await server.connect(serverSide);
  await client.connect(clientSide);

  async function call(name: string, args: Record<string, unknown> = {}, opts: CallOptions = {}): Promise<ToolOutcome> {
    const result = (await client.callTool({ name, arguments: args }, undefined, opts)) as CallToolResult;
    const [block, ...more] = result.content;
    if (block?.type !== 'text' || more.length > 0) throw new Error('expected exactly one text block');
    let json: unknown = null;
    try {
      json = JSON.parse(block.text);
    } catch {
      // plain text from the SDK
    }
    return { isError: result.isError === true, text: block.text, json };
  }

  return { client, call, clock, notifications };
}
