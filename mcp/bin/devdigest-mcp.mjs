#!/usr/bin/env node
/**
 * Launcher for the DevDigest MCP server. There is no build step: tsx runs the
 * TypeScript sources. The tsconfig path is explicit because MCP clients start
 * this file from the repo root (or anywhere), where tsx would not find
 * `mcp/tsconfig.json` and its `@devdigest/shared` / `zod` aliases.
 *
 * stdout belongs to the MCP protocol: this file writes to stderr only.
 */
import { fileURLToPath } from 'node:url';

const packageDir = fileURLToPath(new URL('..', import.meta.url));

try {
  const { register } = await import('tsx/esm/api');
  register({ tsconfig: fileURLToPath(new URL('../tsconfig.json', import.meta.url)) });
  await import(new URL('../src/index.ts', import.meta.url).href);
} catch (err) {
  // "Cannot find package 'x'" = a dependency; a missing source file says "module".
  if (err?.code === 'ERR_MODULE_NOT_FOUND' && /Cannot find package/.test(err.message)) {
    console.error(`devdigest-mcp: dependencies are missing (${err.message}). Run "npm ci" in ${packageDir}`);
  } else {
    console.error('devdigest-mcp: failed to start:', err);
  }
  process.exit(1);
}
