/**
 * Server configuration from environment variables. Pure: the caller passes the
 * environment in. Invalid values throw, so a typo in a cost limit stops the
 * server instead of silently falling back to a default.
 */

export interface Config {
  /** Origin of the DevDigest API, no trailing slash. Always loopback. */
  apiUrl: string;
  /** How long `run_agent_on_pr` waits for a run before returning `running`. */
  runTimeoutMs: number;
  /** New runs this server process may start; 0 disables starting runs. */
  maxRuns: number;
}

export type Env = Readonly<Record<string, string | undefined>>;

/**
 * `.mcp.json` lets one tool call take 900 s, and the requests before the wait
 * may need up to 165 s. A longer wait would lose the run_id with the call.
 */
const MAX_RUN_TIMEOUT_SEC = 700;

const DEFAULT_API_URL = 'http://127.0.0.1:3001';
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost', '[::1]']);

function parseApiUrl(raw: string | undefined): string {
  const value = raw?.trim() || DEFAULT_API_URL;
  // The value is not echoed: a rejected URL may carry credentials.
  const invalid = new Error(
    'DEVDIGEST_API_URL must be a loopback http URL without credentials, path or query, e.g. ' +
      `${DEFAULT_API_URL} (allowed hosts: 127.0.0.1, localhost, [::1])`,
  );
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw invalid;
  }
  const ok =
    url.protocol === 'http:' &&
    LOOPBACK_HOSTS.has(url.hostname) &&
    url.username === '' &&
    url.password === '' &&
    url.pathname === '/' &&
    url.search === '' &&
    url.hash === '';
  if (!ok) throw invalid;
  return url.origin;
}

function parseIntVar(env: Env, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const value = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  if (!(value >= min && value <= max)) {
    throw new Error(`${name} must be a whole number from ${min} to ${max}`);
  }
  return value;
}

export function loadConfig(env: Env): Config {
  return {
    apiUrl: parseApiUrl(env.DEVDIGEST_API_URL),
    runTimeoutMs: parseIntVar(env, 'DEVDIGEST_MCP_RUN_TIMEOUT_SEC', 600, 1, MAX_RUN_TIMEOUT_SEC) * 1000,
    maxRuns: parseIntVar(env, 'DEVDIGEST_MCP_MAX_RUNS', 10, 0, 1000),
  };
}
