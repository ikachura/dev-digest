import { Console } from 'node:console';

/**
 * Entry point: config → API client → server → stdio.
 *
 * stdout carries only protocol messages, so `console` goes to stderr first.
 * The other modules are imported dynamically after that: static imports would
 * be evaluated before this line, and a module that logs while loading would
 * corrupt the protocol stream.
 */
globalThis.console = new Console(process.stderr, process.stderr);

try {
  const [{ StdioServerTransport }, { loadConfig }, { createApiClient }, { createServer }] =
    await Promise.all([
      import('@modelcontextprotocol/sdk/server/stdio.js'),
      import('./config.js'),
      import('./api-client.js'),
      import('./tools.js'),
    ]);

  const config = loadConfig(process.env);
  const server = createServer({ api: createApiClient({ baseUrl: config.apiUrl }), config });

  // The SDK transport does not notice a client that goes away. A review that
  // was already started continues in the DevDigest API.
  const stop = (): never => process.exit(0);
  process.stdin.once('end', stop);
  process.stdin.once('close', stop);

  await server.connect(new StdioServerTransport());
  console.error(`devdigest-mcp: ready, DevDigest API at ${config.apiUrl}`);
} catch (err) {
  // A missing dependency is explained by the launcher.
  if (err instanceof Error && 'code' in err && err.code === 'ERR_MODULE_NOT_FOUND') throw err;
  console.error(`devdigest-mcp: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}

export {};
