import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CiResultArtifact } from '@devdigest/shared';
import { buildAgentFiles } from '@devdigest/ci/manifest.domain.js';
import { RUNNER_PATH } from '@devdigest/ci/constants.js';

/**
 * The built runner, alone in a strange repository (SPEC-09 AC-22): only `index.js` is
 * exported, not the second file ncc writes. A local server stands in for GitHub and
 * OpenRouter; `offline.mjs` sends the model calls there and blocks every other address.
 */

const DIST = path.resolve(__dirname, '../dist/index.js');
const built = existsSync(DIST);
const BASE = 'b'.repeat(40);
const HEAD = 'a'.repeat(40);

it.runIf(process.env.CI)('is built before the tests in CI', () => expect(built).toBe(true));

const OFFLINE = `
import http from 'node:http';
import https from 'node:https';
const { hostname, port } = new URL(process.env.GITHUB_API_URL ?? 'http://127.0.0.1:1');
https.request = (o, cb) => {
  if (o.hostname !== 'openrouter.ai') throw new Error('blocked: ' + o.hostname);
  return http.request({ hostname, port, path: o.path, method: o.method, headers: o.headers }, cb);
};
const realFetch = globalThis.fetch;
globalThis.fetch = (url, init) => {
  if (new URL(url).hostname !== '127.0.0.1') throw new Error('blocked: ' + url);
  return realFetch(url, init);
};
`;

const DIFF = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -1 +1,2 @@
 one
+eval(input)
`;

describe.skipIf(!built)('the built runner', () => {
  let root: string;
  let server: Server;
  let api: string;
  let files: string[];
  let requests: { method: string; url: string; body: string }[];

  beforeAll(async () => {
    root = mkdtempSync(path.join(tmpdir(), 'devdigest-bundle-'));
    writeFileSync(path.join(root, 'offline.mjs'), OFFLINE);
    writeFileSync(
      path.join(root, 'event.json'),
      JSON.stringify({ pull_request: { number: 5, title: 'T', body: null, base: { sha: BASE, ref: 'main' }, head: { sha: HEAD } } }),
    );
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const url = req.url ?? '';
        requests.push({ method: req.method ?? '', url, body: Buffer.concat(chunks).toString('utf8') });
        const json = (value: unknown) => {
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(value));
        };
        if (url === '/api/v1/chat/completions') {
          const finding = {
            id: 'f1', severity: 'CRITICAL', category: 'security', title: 'eval of input', file: 'src/a.ts',
            start_line: 2, end_line: 2, rationale: 'Runs foreign code.', confidence: 0.9, kind: 'finding',
          };
          const review = { verdict: 'approve', summary: 'Fine', score: 90, findings: [finding] };
          return json({
            choices: [{ message: { role: 'assistant', content: JSON.stringify(review) } }],
            usage: { prompt_tokens: 11, completion_tokens: 7, cost: 0.002 },
          });
        }
        if (url.includes('/compare/')) {
          return json({ files: files.map((filename) => ({ filename, status: 'modified' })) });
        }
        if (req.headers.accept?.includes('diff')) return res.end(DIFF);
        if (url.includes('/reviews?')) return json([]);
        return json({ head: { sha: HEAD }, base: { ref: 'main' } });
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    api = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise((done) => server.close(done));
    rmSync(root, { recursive: true, force: true });
  });

  let folders = 0;
  /** A repository with a space in its path, the exported files and only the main bundle. */
  function newRepo(type: 'commonjs' | 'module' | null, bundle: string | Buffer = readFileSync(DIST)) {
    const dir = path.join(root, `my repo ${++folders}`);
    const agent = {
      id: '3f0c1c0e-1111-4222-8333-444455556666', name: 'Reviewer', version: 2, provider: 'openrouter' as const,
      model: 'm/x', system_prompt: 'Review.', strategy: 'auto' as const, ci_fail_on: 'critical' as const,
    };
    const all: { path: string; contents: string | Buffer }[] = [
      ...buildAgentFiles(agent, [{ name: 'Rules', text: 'Be strict.' }]).files,
      { path: RUNNER_PATH, contents: bundle },
      ...(type ? [{ path: 'package.json', contents: JSON.stringify({ type }) }] : []),
    ];
    for (const f of all) {
      mkdirSync(path.dirname(path.join(dir, f.path)), { recursive: true });
      writeFileSync(path.join(dir, f.path), f.contents);
    }
    return dir;
  }

  /** `node .devdigest/runner/index.mjs` as the workflow starts it. */
  async function start(cwd: string, opts: { key?: string; runner?: string; args?: string[]; stdin?: string } = {}) {
    requests = [];
    const output = path.join(cwd, 'output.txt');
    rmSync(output, { force: true });
    const env: NodeJS.ProcessEnv = opts.args
      ? {}
      : {
          GITHUB_API_URL: api,
          GITHUB_TOKEN: 'token',
          GITHUB_REPOSITORY: 'acme/widgets',
          GITHUB_REPOSITORY_ID: '1',
          GITHUB_RUN_ID: '2',
          GITHUB_RUN_ATTEMPT: '1',
          GITHUB_EVENT_PATH: path.join(root, 'event.json'),
          GITHUB_OUTPUT: output,
          DEVDIGEST_AGENT: 'reviewer',
          DEVDIGEST_POST_AS: 'github_review',
          ...(opts.key ? { OPENROUTER_API_KEY: opts.key } : {}),
        };
    const child = spawn(
      process.execPath,
      ['--import', `file://${path.join(root, 'offline.mjs')}`, opts.runner ?? RUNNER_PATH, ...(opts.args ?? [])],
      { cwd, env },
    );
    let stdout = '';
    child.stdout.on('data', (c) => (stdout += c));
    child.stderr.resume(); // Deprecation warnings of Node.
    child.stdin.end(opts.stdin ?? '');
    const code = await new Promise<number | null>((done) => child.on('close', done));
    return { code, stdout, output: existsSync(output) ? readFileSync(output, 'utf8') : '' };
  }

  it.each(['commonjs', 'module', null] as const)('starts with a root package.json of type %s', async (type) => {
    files = ['.devdigest/runner/index.mjs'];
    const cwd = newRepo(type);
    const noKey = await start(cwd);
    expect(noKey).toMatchObject({ code: 1, output: 'outcome=failed\n' });
    expect(noKey.stdout).toMatch(/::error::OPENROUTER_API_KEY is missing/);

    const own = await start(cwd, { key: 'key' });
    expect(own).toMatchObject({ code: 0, output: 'outcome=nothing_to_review\n' });
    expect(requests.map((r) => r.url)).toEqual([
      `/repos/acme/widgets/compare/${BASE}...${HEAD}`,
      '/repos/acme/widgets/pulls/5',
      '/repos/acme/widgets/pulls/5',
      '/repos/acme/widgets/pulls/5/reviews?per_page=100&page=1',
    ]);
  });

  it('starts through a symlink to the folder and to the file', async () => {
    const cwd = newRepo(null);
    const link = path.join(root, 'linked');
    symlinkSync(cwd, link);
    symlinkSync(path.join(cwd, RUNNER_PATH), path.join(cwd, 'runner-link.mjs'));
    for (const res of [
      await start(link, { runner: path.join(link, RUNNER_PATH) }),
      await start(cwd, { runner: 'runner-link.mjs' }),
    ]) {
      expect(res).toMatchObject({ code: 1, output: 'outcome=failed\n' });
    }
  });

  it('makes a whole review alone, without the second file of ncc', async () => {
    files = ['src/a.ts'];
    const cwd = newRepo('commonjs');
    const res = await start(cwd, { key: 'key' });
    expect(res).toMatchObject({ code: 1, output: 'outcome=blocked\n' });
    expect(requests.map((r) => `${r.method} ${r.url.replace(/^\/repos\/acme\/widgets/, '')}`)).toEqual([
      `GET /compare/${BASE}...${HEAD}`,
      'GET /pulls/5',
      'GET /pulls/5',
      'POST /api/v1/chat/completions',
      'POST /pulls/5/reviews',
    ]);
    expect(requests[3]!.body).toContain('Be strict.');
    expect(JSON.parse(requests[4]!.body)).toMatchObject({ commit_id: HEAD, event: 'REQUEST_CHANGES' });
    const result = CiResultArtifact.parse(
      JSON.parse(readFileSync(path.join(cwd, 'devdigest-result.json'), 'utf8')),
    );
    expect(result).toMatchObject({ blockers: 1, cost_usd: 0.002, cost_estimated: false, tokens_in: 11 });
    expect(res.stdout).toContain(`runner ${result.runner_version},`);
  });

  it('prints another version after a change of one byte', async () => {
    const text = readFileSync(DIST, 'utf8');
    const at = text.indexOf('/******/');
    expect(at).toBeGreaterThanOrEqual(0);
    const changed = `${text.slice(0, at + 3)}-${text.slice(at + 4)}`;
    expect(changed).toHaveLength(text.length);
    const version = async (bundle: string) =>
      (await start(newRepo(null, bundle))).stdout.match(/runner ([0-9a-f]{12}),/)?.[1];
    const [a, again, b] = [await version(text), await version(text), await version(changed)];
    expect(a).toBeDefined();
    expect(again).toBe(a);
    expect(b).toBeDefined();
    expect(b).not.toBe(a);
  });

  it('checks a workflow for the studio, with an empty environment', async () => {
    const cwd = newRepo(null);
    const check = (stdin: string) => start(cwd, { args: ['check-workflow'], stdin });
    expect(await check('on: pull_request\n')).toMatchObject({ code: 0, stdout: '' });
    expect(await check('on: pull_request_target # ї\n')).toMatchObject({
      code: 2,
      stdout: expect.stringMatching(/^The workflow must not run on pull_request_target.*\n$/),
    });
    expect(await check('on: [\n')).toMatchObject({ code: 2, stdout: expect.stringMatching(/not valid YAML/) });
  });
});
