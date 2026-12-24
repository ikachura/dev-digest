/**
 * REST payload vs tool result, for the read-only tools.
 *
 *   npm run token-audit -- <owner/name> <pr>
 *
 * "REST" is the size of every response body the tool had to read, i.e. what an
 * agent would put into its context when calling the API itself. Never calls
 * run_agent_on_pr (paid).
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createApiClient } from '../src/api-client.js';
import { loadConfig } from '../src/config.js';
import { createServer } from '../src/tools.js';

const [repo, prArg, ...rest] = process.argv.slice(2);
const pr = Number(prArg);
if (!repo || !Number.isInteger(pr) || pr < 1 || rest.length > 0) {
  console.error('Usage: npm run token-audit -- <owner/name> <pr>');
  process.exit(1);
}

let calls: { path: string; chars: number }[] = [];
const config = loadConfig(process.env);
const api = createApiClient({
  baseUrl: config.apiUrl,
  onResponse: ({ path, chars }) => calls.push({ path, chars }),
});
const server = createServer({ api, config });
const client = new Client({ name: 'token-audit', version: '0.0.0' });
const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
await Promise.all([server.connect(serverSide), client.connect(clientSide)]);

/** Rough estimate: about four characters per token. */
const tokens = (chars: number): number => Math.round(chars / 4);

const tools: { name: string; args: Record<string, unknown> }[] = [
  { name: 'list_agents', args: {} },
  { name: 'get_findings', args: { repo, pr } },
  { name: 'get_conventions', args: { repo } },
  { name: 'get_blast_radius', args: { repo, pr } },
];

const table: Record<string, string | number>[] = [];
const breakdown: string[] = [];
for (const { name, args } of tools) {
  calls = [];
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as { type: string; text?: string }[];
  const body = content.map((c) => c.text ?? '').join('');
  if (result.isError) {
    console.error(`${name} failed: ${body}`);
    process.exitCode = 1;
    continue;
  }
  const rest = calls.reduce((sum, c) => sum + c.chars, 0);
  table.push({
    tool: name,
    'REST chars': rest,
    'tool chars': body.length,
    'REST tokens (est.)': tokens(rest),
    'tool tokens (est.)': tokens(body.length),
    saved: rest > 0 ? `${Math.round((1 - body.length / rest) * 100)}%` : 'n/a',
  });
  for (const c of calls) breakdown.push(`  ${name}: GET ${c.path} = ${c.chars} chars`);
}

const listed = JSON.stringify(await client.listTools()).length;
console.table(table);
console.log(`REST responses behind each tool:\n${breakdown.join('\n')}`);
console.log(`tools/list: ${listed} chars, about ${tokens(listed)} tokens (paid once per session)`);
console.log('Tokens are an estimate (characters / 4), not a tokenizer count.');
await client.close();
