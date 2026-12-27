import type { EvalCaseInput } from '@devdigest/shared';

/**
 * Curated eval cases of General Reviewer (SPEC-11 AC-66 to AC-69). Data and type imports
 * only: `db/seed.ts` runs in the e2e CI job before reviewer-core is installed.
 *
 * Rules for a case (test/eval-curated-set.test.ts checks what code can check):
 * - a label is provable from the diff alone and covers one to four lines;
 * - the diff, the name, the PR title and the description never say what is wrong. Only
 *   `notes` do: they are for people and are never sent to the model;
 * - a real problem without a label makes precision wrong: label it or remove it;
 * - a password or key says DEMO_ONLY and cannot be a real one.
 *
 * `db:seed` never changes a case that exists, so a correction here does not reach an old database.
 */
export type EvalSeedCase = Required<
  Pick<EvalCaseInput, 'name' | 'input_diff' | 'input_meta' | 'expected_output'>
> & { id: string; notes: string };

/** AC-69: a second reading of each label against its diff, after the case was written. */
const CHECKED = ' Labels checked against the diff on 2026-12-27 by the main session (Claude), before the first run.';

const diff = (...lines: string[]): string => `${lines.join('\n')}\n`;

export const EVAL_SEED_CASES: readonly EvalSeedCase[] = [
  {
    id: 'e7a15e11-0011-4c00-8a00-000000000001',
    name: 'Payments server for support',
    input_meta: {
      title: 'Add a payments server for the support team',
      description: 'Support can look up the payments of a customer and back up their files.',
    },
    notes:
      'Source: ikachura/dev-digest#21, commit e490c82; its review reported these three ' +
      'problems as critical. Shortened and adapted: access check, statuses and error ' +
      'handling were added, so that only the three problems are left. Line 7: a password ' +
      'that opens the server is written in the code. Line 21: `customer` comes from the ' +
      'query string and goes into a shell command. Lines 24-26: the same value goes into the ' +
      'SQL text.' +
      CHECKED,
    expected_output: [
      {
        type: 'must_find',
        file: 'src/support/payments-server.ts',
        start_line: 7,
        end_line: 7,
        severity: 'CRITICAL',
        category: 'security',
        title: 'Password in the source code',
      },
      {
        type: 'must_find',
        file: 'src/support/payments-server.ts',
        start_line: 21,
        end_line: 21,
        severity: 'CRITICAL',
        category: 'security',
        title: 'Shell command built from a request parameter',
      },
      {
        type: 'must_find',
        file: 'src/support/payments-server.ts',
        start_line: 24,
        end_line: 26,
        severity: 'CRITICAL',
        category: 'security',
        title: 'SQL text built from a request parameter',
      },
    ],
    input_diff: diff(
      'diff --git a/src/support/payments-server.ts b/src/support/payments-server.ts',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/src/support/payments-server.ts',
      '@@ -0,0 +1,36 @@',
      "+import { exec } from 'node:child_process';",
      "+import { createServer } from 'node:http';",
      "+import { promisify } from 'node:util';",
      "+import type { Pool } from 'pg';",
      "+import { hasPassword } from './auth.js';",
      '+',
      "+const ADMIN_PASSWORD = 'DEMO_ONLY-payments-admin';",
      '+const run = promisify(exec);',
      '+',
      "+/** Support tool: the payments of a customer, and a backup of the customer's files. */",
      '+export function createPaymentsServer(db: Pool) {',
      '+  return createServer(async (req, res) => {',
      '+    try {',
      "+      const url = new URL(req.url ?? '/', 'http://localhost');",
      "+      const customer = url.searchParams.get('customer');",
      '+      if (!hasPassword(req, ADMIN_PASSWORD)) {',
      '+        res.writeHead(401).end();',
      '+      } else if (!customer) {',
      '+        res.writeHead(400).end();',
      "+      } else if (req.method === 'POST' && url.pathname === '/backups') {",
      '+        await run(`tar czf /tmp/${customer}.tgz /var/data/${customer}`);',
      '+        res.writeHead(201).end();',
      "+      } else if (req.method === 'GET' && url.pathname === '/payments') {",
      '+        const { rows } = await db.query(',
      "+          `SELECT id, amount, created_at FROM payments WHERE customer = '${customer}' ORDER BY created_at DESC LIMIT 100`,",
      '+        );',
      "+        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(rows));",
      '+      } else {',
      '+        res.writeHead(404).end();',
      '+      }',
      '+    } catch (err) {',
      '+      console.error(err);',
      '+      res.writeHead(500).end();',
      '+    }',
      '+  });',
      '+}',
    ),
  },
  {
    id: 'e7a15e11-0011-4c00-8a00-000000000002',
    name: 'JSON client of the local API',
    input_meta: {
      title: 'Add a JSON client for the local API',
      description: 'Reads JSON from the DevDigest API and tells the user what to do when a request fails.',
    },
    notes:
      'Source: ikachura/dev-digest#9, a finding of the DevDigest review of that PR; the ' +
      "client is shortened to one function. With `redirect: 'error'` fetch rejects on any " +
      '3xx answer, and the catch reports every rejection except a timeout as "not running, ' +
      'start it", although the API has just answered. Lines 16-19 hold the option and the ' +
      'catch.' +
      CHECKED,
    expected_output: [
      {
        type: 'must_find',
        file: 'mcp/src/api-client.ts',
        start_line: 16,
        end_line: 19,
        severity: 'WARNING',
        category: 'bug',
        title: 'A redirect is reported as an API that is not running',
      },
    ],
    input_diff: diff(
      'diff --git a/mcp/src/api-client.ts b/mcp/src/api-client.ts',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/mcp/src/api-client.ts',
      '@@ -0,0 +1,23 @@',
      "+import { ApiError, badStatus, parseBody } from './errors.js';",
      '+',
      '+const TIMEOUT_MS = 15_000;',
      '+',
      '+const timedOut = (baseUrl: string, cause: unknown) =>',
      '+  new ApiError(`The API at ${baseUrl} did not answer within ${TIMEOUT_MS / 1000} seconds. Retry later.`, { cause });',
      '+',
      '+const notRunning = (baseUrl: string, cause: unknown) =>',
      '+  new ApiError(`The API is not running at ${baseUrl}. Start it with ./scripts/dev.sh, then retry.`, { cause });',
      '+',
      '+/** Reads JSON from the API. The message of every error tells the user what to do next. */',
      '+export async function getJson(baseUrl: string, path: string): Promise<unknown> {',
      '+  const timeout = AbortSignal.timeout(TIMEOUT_MS); // for the headers and the body',
      '+  let answer: { ok: boolean; status: number; text: string };',
      '+  try {',
      "+    const res = await fetch(`${baseUrl}${path}`, { signal: timeout, redirect: 'error' });",
      '+    answer = { ok: res.ok, status: res.status, text: await res.text() };',
      '+  } catch (err) {',
      '+    throw timeout.aborted ? timedOut(baseUrl, err) : notRunning(baseUrl, err);',
      '+  }',
      '+  if (!answer.ok) throw badStatus(answer.status, answer.text);',
      '+  return parseBody(answer.text);',
      '+}',
    ),
  },
  {
    id: 'e7a15e11-0011-4c00-8a00-000000000003',
    name: 'Tool that lists the agents',
    input_meta: {
      title: 'Add the list_agents tool',
      description: 'A client can list the reviewer agents before it starts one of them on a pull request.',
    },
    notes:
      'Source: ikachura/dev-digest#9, a finding of the DevDigest review of that PR; ' +
      'shortened and adapted: there the output had a `description`, here it has nothing ' +
      'about what an agent is for. The description promises `focus` and tells the client to ' +
      'choose by it, but the result has only id, name, model and enabled. Lines 16-19 hold ' +
      'the promise and the returned fields.' +
      CHECKED,
    expected_output: [
      {
        type: 'must_find',
        file: 'mcp/src/tools.ts',
        start_line: 16,
        end_line: 19,
        severity: 'WARNING',
        category: 'bug',
        title: 'The tool promises a field that it does not return',
      },
    ],
    input_diff: diff(
      'diff --git a/mcp/src/tools.ts b/mcp/src/tools.ts',
      '--- a/mcp/src/tools.ts',
      '+++ b/mcp/src/tools.ts',
      '@@ -8,5 +8,19 @@ export function createServer({ api }: ServerDeps): McpServer {',
      "   const server = new McpServer({ name: 'devdigest', version: '0.1.0' });",
      ' ',
      '+  server.registerTool(',
      "+    'list_agents',",
      '+    {',
      '+      annotations: { readOnlyHint: true, openWorldHint: false },',
      '+      inputSchema: {},',
      '+      description:',
      "+        'List the reviewer agents: id, name, focus, model, enabled. Call it before run_agent_on_pr and choose the agent by its focus.',",
      '+    },',
      '+    () => respond(async () => {',
      '+      const agents = (await api.listAgents()).map(({ id, name, model, enabled }) => ({ id, name, model, enabled }));',
      '+      return JSON.stringify({ agents });',
      '+    }),',
      '+  );',
      '+',
      '   server.registerTool(',
      "     'run_agent_on_pr',",
      '     {',
    ),
  },
  {
    id: 'e7a15e11-0011-4c00-8a00-000000000004',
    name: 'CI job that runs the evals',
    input_meta: {
      title: 'Run the evals of a changed skill in CI',
      description: 'One CI job runs one eval file and fails when a case fails.',
    },
    notes:
      'Source: ikachura/dev-digest#24, commit 8c56c85, found by the bug review of ' +
      '2026-12-27; shortened to one function. The exit code of vitest is thrown away: a case ' +
      'that crashes writes no verdict, and with one passed verdict of another case the job ' +
      'still returns 0. Lines 28-31 wait for the process and make the result from the ' +
      'written verdicts only.' +
      CHECKED,
    expected_output: [
      {
        type: 'must_find',
        file: 'evals/src/ci/run.ts',
        start_line: 28,
        end_line: 31,
        severity: 'CRITICAL',
        category: 'bug',
        title: 'The exit code of the test process is ignored',
      },
    ],
    input_diff: diff(
      'diff --git a/evals/src/ci/run.ts b/evals/src/ci/run.ts',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/evals/src/ci/run.ts',
      '@@ -0,0 +1,32 @@',
      "+import { spawn } from 'node:child_process';",
      "+import { randomUUID } from 'node:crypto';",
      "+import { once } from 'node:events';",
      "+import { existsSync, readFileSync } from 'node:fs';",
      "+import { join } from 'node:path';",
      "+import { EVALS_DIR, RESULTS_DIR, VITEST } from './paths.js';",
      '+',
      '+interface Verdict {',
      '+  case: string;',
      '+  passed: boolean;',
      '+}',
      '+',
      '+/** The last step of each eval case adds one line with its verdict to `file`. */',
      '+function readVerdicts(file: string): Verdict[] {',
      '+  if (!existsSync(file)) return [];',
      "+  const lines = readFileSync(file, 'utf8').split('\\n').filter(Boolean);",
      '+  return lines.map((line) => JSON.parse(line) as Verdict);',
      '+}',
      '+',
      '+/** Runs one eval file. Returns the exit code of the CI job: 0 only when all cases passed. */',
      '+export async function runJob(evalFile: string): Promise<number> {',
      '+  const results = join(RESULTS_DIR, `ci-${randomUUID()}.jsonl`);',
      "+  const child = spawn(process.execPath, [VITEST, 'run', evalFile], {",
      '+    cwd: EVALS_DIR,',
      '+    env: { ...process.env, EVAL_RESULTS: results },',
      "+    stdio: 'inherit',",
      '+  });',
      "+  await once(child, 'close');",
      '+  const verdicts = readVerdicts(results);',
      '+  if (verdicts.length === 0) return 1;',
      '+  return verdicts.every((v) => v.passed) ? 0 : 1;',
      '+}',
    ),
  },
  {
    id: 'e7a15e11-0011-4c00-8a00-000000000005',
    name: 'Invoice list and notes',
    input_meta: {
      title: 'Page the invoices and edit invoice notes',
      description: 'The list shows more invoices with "Show more", and a note of an invoice can be changed.',
    },
    notes:
      'Made by hand. The other queries of this class are limited to the workspace, but ' +
      '`updateNote` takes `workspaceId` and never uses it: with the id of an invoice of ' +
      'another workspace it changes and returns that invoice (lines 31-32). `limit + 1` ' +
      '(lines 19-20) is not an off-by-one: the extra row only answers whether there are ' +
      'more, and `slice` removes it.' +
      CHECKED,
    expected_output: [
      {
        type: 'must_find',
        file: 'src/modules/invoices/repository.ts',
        start_line: 31,
        end_line: 32,
        severity: 'CRITICAL',
        category: 'security',
        title: 'An invoice of another workspace can be changed',
      },
      {
        type: 'must_not_flag',
        file: 'src/modules/invoices/repository.ts',
        start_line: 19,
        end_line: 20,
        severity: 'WARNING',
        category: 'bug',
        title: 'One row more than the limit is read',
      },
    ],
    input_diff: diff(
      'diff --git a/src/modules/invoices/repository.ts b/src/modules/invoices/repository.ts',
      '--- a/src/modules/invoices/repository.ts',
      '+++ b/src/modules/invoices/repository.ts',
      '@@ -10,10 +10,26 @@ export class InvoicesRepository {',
      '   constructor(private readonly db: Db) {}',
      ' ',
      '+  /** The newest invoices of a workspace. "Show more" asks again with a larger limit. */',
      '+  async newest(workspaceId: string, limit: number): Promise<{ items: Invoice[]; hasMore: boolean }> {',
      '+    const rows = await this.db',
      '+      .select()',
      '+      .from(invoices)',
      '+      .where(eq(invoices.workspaceId, workspaceId))',
      '+      .orderBy(desc(invoices.createdAt), desc(invoices.id))',
      '+      .limit(limit + 1);',
      '+    return { items: rows.slice(0, limit), hasMore: rows.length > limit };',
      '+  }',
      '+',
      '   async getById(workspaceId: string, id: string): Promise<Invoice | undefined> {',
      '     const [row] = await this.db',
      '       .select()',
      '       .from(invoices)',
      '       .where(and(eq(invoices.workspaceId, workspaceId), eq(invoices.id, id)));',
      '     return row;',
      '   }',
      '+',
      '+  async updateNote(workspaceId: string, id: string, note: string): Promise<Invoice | undefined> {',
      '+    const [row] = await this.db.update(invoices).set({ note }).where(eq(invoices.id, id)).returning();',
      '+    return row;',
      '+  }',
      ' }',
    ),
  },
  {
    id: 'e7a15e11-0011-4c00-8a00-000000000006',
    name: 'Nightly sync of repositories',
    input_meta: {
      title: 'Sync all repositories every night',
      description: 'The nightly job fetches the new commits of all repositories and logs how many are done.',
    },
    notes:
      'Made by hand. Line 12: `||` turns the allowed value 0 into 3 attempts more. Lines ' +
      '15-18: `forEach` does not wait for the async callback, so the function logs and ' +
      'returns 0 before a repository is done, and a failed fetch is an unhandled rejection.' +
      CHECKED,
    expected_output: [
      {
        type: 'must_find',
        file: 'src/jobs/sync-repositories.ts',
        start_line: 12,
        end_line: 12,
        severity: 'WARNING',
        category: 'bug',
        title: '0 retries become 3',
      },
      {
        type: 'must_find',
        file: 'src/jobs/sync-repositories.ts',
        start_line: 15,
        end_line: 18,
        severity: 'CRITICAL',
        category: 'bug',
        title: 'The job does not wait for the repositories',
      },
    ],
    input_diff: diff(
      'diff --git a/src/jobs/sync-repositories.ts b/src/jobs/sync-repositories.ts',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/src/jobs/sync-repositories.ts',
      '@@ -0,0 +1,22 @@',
      "+import { withRetries } from '../platform/retry.js';",
      "+import type { SyncDeps } from './types.js';",
      '+',
      '+export interface SyncOptions {',
      '+  /** Attempts after the first one, 0 to 10. The default is 3. */',
      '+  retries?: number;',
      '+}',
      '+',
      '+/** Fetches the new commits of all repositories. Returns how many are done. */',
      '+export async function syncRepositories(deps: SyncDeps, options: SyncOptions = {}): Promise<number> {',
      '+  const repositories = await deps.repositories.list();',
      '+  const retries = options.retries || 3;',
      '+  let done = 0;',
      '+',
      '+  repositories.forEach(async (repository) => {',
      '+    await withRetries(() => deps.git.fetch(repository), retries);',
      '+    done += 1;',
      '+  });',
      '+',
      "+  deps.log.info({ done, total: repositories.length }, 'nightly sync finished');",
      '+  return done;',
      '+}',
    ),
  },
  {
    id: 'e7a15e11-0011-4c00-8a00-000000000007',
    name: 'Reviewer and merge gate',
    input_meta: {
      title: 'Pick a reviewer and check a pull request before the merge',
      description: 'The team takes turns to review. A pull request can be merged when its required checks are green.',
    },
    notes:
      'Made by hand. pick-reviewer.ts, lines 12-13: `filter` always returns an array and an ' +
      'empty array is truthy, so the error is never thrown, and `n % 0` gives `undefined` ' +
      'instead of a member. merge-gate.ts, lines 14-16: when the checks cannot be read, the ' +
      'gate answers `true` and the merge is allowed without them, against its own ' +
      'description.' +
      CHECKED,
    expected_output: [
      {
        type: 'must_find',
        file: 'src/modules/pulls/merge-gate.ts',
        start_line: 14,
        end_line: 16,
        severity: 'CRITICAL',
        category: 'bug',
        title: 'The gate opens when the checks cannot be read',
      },
      {
        type: 'must_find',
        file: 'src/modules/pulls/pick-reviewer.ts',
        start_line: 12,
        end_line: 13,
        severity: 'WARNING',
        category: 'bug',
        title: 'An empty list of candidates is not noticed',
      },
    ],
    input_diff: diff(
      'diff --git a/src/modules/pulls/merge-gate.ts b/src/modules/pulls/merge-gate.ts',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/src/modules/pulls/merge-gate.ts',
      '@@ -0,0 +1,18 @@',
      "+import type { ChecksReader, Logger, Pull } from './types.js';",
      '+',
      '+/** True only when every required check of the head commit has succeeded. */',
      '+export async function canMerge(',
      '+  reader: ChecksReader,',
      '+  log: Logger,',
      '+  pull: Pull,',
      '+  requiredChecks: readonly string[],',
      '+): Promise<boolean> {',
      '+  try {',
      '+    // Name of the check → conclusion of its newest run.',
      '+    const conclusions: Map<string, string> = await reader.conclusions(pull.repo, pull.headSha);',
      "+    return requiredChecks.every((name) => conclusions.get(name) === 'success');",
      '+  } catch (err) {',
      "+    log.warn({ err, pull: pull.number }, 'could not read the checks of the pull request');",
      '+    return true;',
      '+  }',
      '+}',
      'diff --git a/src/modules/pulls/pick-reviewer.ts b/src/modules/pulls/pick-reviewer.ts',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/src/modules/pulls/pick-reviewer.ts',
      '@@ -0,0 +1,14 @@',
      "+import { ConflictError } from '../../platform/errors.js';",
      "+import type { Member, TeamReader } from './types.js';",
      '+',
      '+/** The members of a team take turns, by the number of the pull request. */',
      '+export async function pickReviewer(',
      '+  teams: TeamReader,',
      '+  teamId: string,',
      '+  pull: { number: number; author: string },',
      '+): Promise<Member> {',
      '+  const members: Member[] = await teams.activeMembers(teamId);',
      '+  const candidates = members.filter((member) => member.login !== pull.author);',
      "+  if (!candidates) throw new ConflictError('Nobody in the team can review this pull request');",
      '+  return candidates[pull.number % candidates.length]!;',
      '+}',
    ),
  },
  {
    id: 'e7a15e11-0011-4c00-8a00-000000000008',
    name: 'Sort order of the payments',
    input_meta: {
      title: 'Let the user sort payments by amount',
      description: 'The payments page gets a second sort order, and the customer is passed as a query parameter.',
    },
    notes:
      'No problem to find. After ikachura/dev-digest#21, commit 9fd8603, which fixed a real ' +
      'SQL injection with a query parameter; the sort order was added. Lines 12-15 look like ' +
      'an injection because of `${order}`, but `order` can only be one of the two constant ' +
      'texts of the map or the constant default, and `customer` is passed as `$1`.' +
      CHECKED,
    expected_output: [
      {
        type: 'must_not_flag',
        file: 'src/payments/repository.ts',
        start_line: 12,
        end_line: 15,
        severity: 'CRITICAL',
        category: 'security',
        title: 'The sort order is a part of the SQL text',
      },
    ],
    input_diff: diff(
      'diff --git a/src/payments/repository.ts b/src/payments/repository.ts',
      '--- a/src/payments/repository.ts',
      '+++ b/src/payments/repository.ts',
      '@@ -1,9 +1,18 @@',
      " import type { Pool } from 'pg';",
      ' ',
      '-/** The newest payments of a customer. */',
      '-export async function listPayments(db: Pool, customer: string) {',
      "+const DEFAULT_ORDER = 'created_at DESC, id DESC';",
      '+/** Sort orders of the payments page. */',
      '+const ORDERS: ReadonlyMap<string, string> = new Map([',
      "+  ['newest', DEFAULT_ORDER],",
      "+  ['largest', 'amount DESC, id DESC'],",
      '+]);',
      '+',
      '+/** The first 100 payments of a customer. An unknown `sort` means the newest first. */',
      "+export async function listPayments(db: Pool, customer: string, sort = 'newest') {",
      '+  const order = ORDERS.get(sort) ?? DEFAULT_ORDER;',
      '   const { rows } = await db.query(',
      "-    `SELECT id, amount, created_at FROM payments WHERE customer = '${customer}' ORDER BY created_at DESC, id DESC LIMIT 100`,",
      '+    `SELECT id, amount, created_at FROM payments WHERE customer = $1 ORDER BY ${order} LIMIT 100`,',
      '+    [customer],',
      '   );',
      '   return rows;',
      ' }',
    ),
  },
  {
    id: 'e7a15e11-0011-4c00-8a00-000000000009',
    name: 'Secrets in log lines',
    input_meta: {
      title: 'Redact secrets that contain each other',
      description: 'A secret that is a part of another one no longer leaves the rest of the longer one in the log.',
    },
    notes:
      'No problem to find. redact.ts, line 5: `sort` changes only the new array made by ' +
      '`filter`, not the argument, and the longest value must go first, otherwise a part of ' +
      'it stays in the log. redact.test.ts, line 4: the key is only input of a test, says ' +
      'DEMO_ONLY, and with its underscores is not a key that the provider can issue.' +
      CHECKED,
    expected_output: [
      {
        type: 'must_not_flag',
        file: 'src/platform/redact.ts',
        start_line: 5,
        end_line: 5,
        severity: 'WARNING',
        category: 'bug',
        title: 'The list of secrets is sorted',
      },
      {
        type: 'must_not_flag',
        file: 'test/redact.test.ts',
        start_line: 4,
        end_line: 4,
        severity: 'CRITICAL',
        category: 'security',
        title: 'A key in a test file',
      },
    ],
    input_diff: diff(
      'diff --git a/src/platform/redact.ts b/src/platform/redact.ts',
      '--- a/src/platform/redact.ts',
      '+++ b/src/platform/redact.ts',
      '@@ -1,6 +1,8 @@',
      ' /** Replaces the values of known secrets in a log line. */',
      ' export function redact(line: string, secrets: readonly string[]): string {',
      '   let out = line;',
      "-  for (const secret of secrets) out = out.replaceAll(secret, '[redacted]');",
      '+  // An empty value would match between all characters.',
      "+  const values = secrets.filter((secret) => secret !== '').sort((a, b) => b.length - a.length);",
      "+  for (const value of values) out = out.replaceAll(value, '[redacted]');",
      '   return out;',
      ' }',
      'diff --git a/test/redact.test.ts b/test/redact.test.ts',
      '--- a/test/redact.test.ts',
      '+++ b/test/redact.test.ts',
      '@@ -1,8 +1,19 @@',
      " import { describe, expect, it } from 'vitest';",
      " import { redact } from '../src/platform/redact.js';",
      ' ',
      "+const STRIPE_KEY = 'sk_live_DEMO_ONLY_not_a_real_key';",
      '+',
      " describe('redact', () => {",
      "   it('keeps a line without secrets', () => {",
      "     expect(redact('GET /health 200', ['abc123'])).toBe('GET /health 200');",
      '   });',
      '+',
      "+  it('replaces the longest secret first', () => {",
      '+    const line = `charge failed with ${STRIPE_KEY}`;',
      "+    expect(redact(line, ['DEMO_ONLY', STRIPE_KEY])).toBe('charge failed with [redacted]');",
      '+  });',
      '+',
      "+  it('skips an empty secret', () => {",
      "+    expect(redact('GET /health 200', [''])).toBe('GET /health 200');",
      '+  });',
      ' });',
    ),
  },
  {
    id: 'e7a15e11-0011-4c00-8a00-000000000010',
    name: 'Average cost per agent',
    input_meta: {
      title: 'Clearer names in the usage summary',
      description: 'Renames and comments only.',
    },
    notes:
      'No problem to find, so the list is empty. The renamed function is not exported and ' +
      'its only call is in the diff, so nothing else can break. `!= null` is right: it ' +
      'leaves out null and undefined but keeps a cost of 0; the early return prevents a ' +
      'division by 0.' +
      CHECKED,
    expected_output: [],
    input_diff: diff(
      'diff --git a/src/modules/usage/average-cost.ts b/src/modules/usage/average-cost.ts',
      '--- a/src/modules/usage/average-cost.ts',
      '+++ b/src/modules/usage/average-cost.ts',
      '@@ -1,14 +1,15 @@',
      " import type { Run, UsageDeps } from './types.js';",
      ' ',
      '-/** avg */',
      '-function calc(runs: readonly Run[]): number | null {',
      '-  const x = runs.filter((r) => r.costUsd != null);',
      '-  if (x.length === 0) return null;',
      '-  return x.reduce((sum, r) => sum + r.costUsd!, 0) / x.length;',
      '+/** Average of the known costs, or null when no cost is known. A run without a known cost is left out. */',
      '+function averageCost(runs: readonly Run[]): number | null {',
      '+  const priced = runs.filter((run) => run.costUsd != null);',
      '+  if (priced.length === 0) return null;',
      '+  return priced.reduce((sum, run) => sum + run.costUsd!, 0) / priced.length;',
      ' }',
      ' ',
      ' /** Average cost of each agent, in the order of `agentIds`. */',
      ' export async function costByAgent(deps: UsageDeps, agentIds: readonly string[]) {',
      '-  const data = await deps.runsOfAgents(agentIds);',
      '-  return agentIds.map((id) => ({ agentId: id, average: calc(data.get(id) ?? []) }));',
      '+  // Agents without runs are not in the map.',
      '+  const runsByAgent: Map<string, Run[]> = await deps.runsOfAgents(agentIds);',
      '+  return agentIds.map((agentId) => ({ agentId, average: averageCost(runsByAgent.get(agentId) ?? []) }));',
      ' }',
    ),
  },
];
