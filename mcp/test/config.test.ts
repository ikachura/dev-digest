import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

describe('loadConfig', () => {
  it('uses the documented defaults, also for blank values', () => {
    const defaults = { apiUrl: 'http://127.0.0.1:3001', runTimeoutMs: 600_000, maxRuns: 10 };
    expect(loadConfig({})).toEqual(defaults);
    expect(
      loadConfig({
        DEVDIGEST_API_URL: ' ',
        DEVDIGEST_MCP_RUN_TIMEOUT_SEC: '',
        DEVDIGEST_MCP_MAX_RUNS: '',
      }),
    ).toEqual(defaults);
  });

  it.each([
    ['http://localhost:4000', 'http://localhost:4000'],
    ['http://127.0.0.1:3001/', 'http://127.0.0.1:3001'],
    ['http://[::1]:3001', 'http://[::1]:3001'],
  ])('accepts loopback %s', (url, origin) => {
    expect(loadConfig({ DEVDIGEST_API_URL: url }).apiUrl).toBe(origin);
  });

  it.each([
    'https://127.0.0.1:3001',
    'http://0.0.0.0:3001',
    'http://192.168.1.5:3001',
    'http://api.example.com',
    'http://localhost.example.com',
    'http://127.0.0.1@example.com',
    'http://user:secret@127.0.0.1:3001',
    'http://127.0.0.1:3001/api',
    'http://127.0.0.1:3001/?a=1',
    'http://127.0.0.1:3001/#x',
    'file:///etc/passwd',
    '127.0.0.1:3001',
    'nonsense',
  ])('rejects %s without echoing it', (url) => {
    let message = '';
    try {
      loadConfig({ DEVDIGEST_API_URL: url });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain('DEVDIGEST_API_URL must be a loopback http URL');
    expect(message).not.toContain('secret');
  });

  it('reads the limits; 0 runs is a valid way to disable starting runs', () => {
    const config = loadConfig({ DEVDIGEST_MCP_RUN_TIMEOUT_SEC: '30', DEVDIGEST_MCP_MAX_RUNS: '0' });
    expect(config).toMatchObject({ runTimeoutMs: 30_000, maxRuns: 0 });
  });

  it.each(['-1', '1.5', 'ten', '1e3', '0x10', 'Infinity', '100000'])(
    'refuses %s as a limit instead of falling back to the default',
    (value) => {
      expect(() => loadConfig({ DEVDIGEST_MCP_MAX_RUNS: value })).toThrow('DEVDIGEST_MCP_MAX_RUNS');
      expect(() => loadConfig({ DEVDIGEST_MCP_RUN_TIMEOUT_SEC: value })).toThrow(
        'DEVDIGEST_MCP_RUN_TIMEOUT_SEC',
      );
    },
  );

  it('refuses a zero wait limit, and one longer than the client waits for a tool', () => {
    expect(() => loadConfig({ DEVDIGEST_MCP_RUN_TIMEOUT_SEC: '0' })).toThrow('from 1 to');
    expect(() => loadConfig({ DEVDIGEST_MCP_RUN_TIMEOUT_SEC: '701' })).toThrow('from 1 to 700');
  });
});
