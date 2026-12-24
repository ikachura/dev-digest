/** The real process, started as `.mcp.json` starts it, against a loopback fake API. */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { FakeApi, PR_ID, PR_NUMBER, REPO, REPO_ID, SECRET_PROMPT } from './helpers/fake-api.js';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const { devdigest } = JSON.parse(readFileSync(new URL('../../.mcp.json', import.meta.url), 'utf8')).mcpServers;
/** `${VAR:-fallback}` with the variable unset, which is how a fresh checkout runs. */
const expand = (value: string): string => value.replace(/\$\{\w+:-([^}]*)\}/g, '$1');

const children: ReturnType<typeof spawn>[] = [];
afterAll(() => {
  for (const child of children) child.kill('SIGKILL');
});

function start(apiUrl: string) {
  const child = spawn(process.execPath, (devdigest.args as string[]).map(expand), {
    cwd: repoRoot,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, DEVDIGEST_API_URL: apiUrl },
  });
  children.push(child);
  let stdout = '';
  let stderr = '';
  const waiting = new Map<number, (message: any) => void>();
  let parsed = 0;
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    stdout += chunk;
    const lines = stdout.split('\n').slice(0, -1);
    for (; parsed < lines.length; parsed += 1) {
      try {
        const message = JSON.parse(lines[parsed]!);
        waiting.get(message.id)?.(message);
      } catch {
        // kept in stdout; the test asserts on every line
      }
    }
  });
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
  const exit = new Promise<number | null>((resolve) => child.on('close', resolve));

  const send = (message: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  let id = 0;
  const request = (method: string, params: object = {}): Promise<any> => {
    id += 1;
    const answer = new Promise((resolve, reject) => {
      waiting.set(id, resolve);
      void exit.then((code) => reject(new Error(`server exited with ${code}: ${stderr}`)));
    });
    send({ id, method, params });
    return answer;
  };
  return { child, exit, send, request, stdout: () => stdout, stderr: () => stderr };
}

describe('stdio server', { timeout: 20_000 }, () => {
  it('speaks only JSON-RPC on stdout, sends no Origin and exits when stdin closes', async () => {
    const fake = new FakeApi();
    const api = await fake.listen();
    try {
      const server = start(api.url);
      const init = await server.request('initialize', {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'test', version: '0' },
      });
      expect(init.result.serverInfo.name).toBe('devdigest');
      server.send({ method: 'notifications/initialized' });

      const listed = await server.request('tools/list');
      expect(listed.result.tools.map((t: { name: string }) => t.name)).toEqual([
        'list_agents',
        'run_agent_on_pr',
        'get_findings',
        'get_conventions',
        'get_blast_radius',
      ]);

      const agents = await server.request('tools/call', { name: 'list_agents', arguments: {} });
      const text: string = agents.result.content[0].text;
      expect(JSON.parse(text).total).toBe(3);
      expect(text).not.toContain(SECRET_PROMPT);

      const strict = await server.request('tools/call', {
        name: 'get_blast_radius',
        arguments: { repo: REPO, pr: PR_NUMBER, max: 5 },
      });
      expect(strict.result.isError).toBe(true);
      expect(strict.result.content[0].text).toContain("'max'");
      expect(fake.log.map((r) => r.path)).toEqual(['/agents']);

      const map = await server.request('tools/call', {
        name: 'get_blast_radius',
        arguments: { repo: REPO, pr: PR_NUMBER },
      });
      expect(JSON.parse(map.result.content[0].text)).toMatchObject({ status: 'ready', omitted_symbols: 0 });
      expect(fake.log.map((r) => `${r.method} ${r.path}`)).toEqual([
        'GET /agents',
        'GET /repos',
        `GET /repos/${REPO_ID}/pulls`,
        `GET /pulls/${PR_ID}`,
        `GET /pulls/${PR_ID}/blast`,
      ]);
      expect(fake.log[0]?.headers).not.toHaveProperty('origin');

      server.child.stdin.end();
      expect(await server.exit).toBe(0);

      const lines = server.stdout().split('\n');
      expect(lines.pop()).toBe('');
      expect(lines).toHaveLength(5);
      for (const line of lines) expect(JSON.parse(line).jsonrpc).toBe('2.0');
      expect(server.stderr()).toContain('ready');
    } finally {
      await api.close();
    }
  });

  it('refuses a non-loopback API URL: exit 1, message on stderr, empty stdout', async () => {
    const server = start('http://api.example.com');
    expect(await server.exit).toBe(1);
    expect(server.stdout()).toBe('');
    expect(server.stderr()).toContain('DEVDIGEST_API_URL must be a loopback http URL');
  });
});
