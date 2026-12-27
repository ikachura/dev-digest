import http from 'node:http';
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');

describe('files of the eval pipeline (AC-70)', () => {
  it.each(['eval-ci.ts', 'knowledge.ts'])('%s is the same in both copies', (file) => {
    // the client parses what the server sends
    expect(read(`client/src/vendor/shared/contracts/${file}`)).toBe(
      read(`server/src/vendor/shared/contracts/${file}`),
    );
  });

  it('the spec exists', () => {
    // the homework asks for a committed spec
    expect(existsSync(new URL('specs/SPEC-11-eval-pipeline.md', root))).toBe(true);
  });
});

/**
 * Only in `pnpm verify:l06`: its setup file is what is tested here. `it.fails` turns the
 * failure of the guard into a pass, so a guard that does nothing makes these tests red.
 */
describe.runIf(process.env.NO_NETWORK_GUARD === 'on')('the network guard of verify:l06', () => {
  // This machine only, so nothing leaves it even without the guard. Not a port below 1024:
  // `fetch` refuses many of them itself, before it opens a connection.
  const url = 'http://127.0.0.1:61234/';

  it.fails('fails a test whose code catches the error of fetch', async () => {
    await fetch(url).catch(() => undefined);
  });

  it.fails('fails a test whose code catches the error of node:http', async () => {
    await new Promise((resolve) => {
      try {
        http.get(url, resolve).on('error', resolve);
      } catch (err) {
        resolve(err);
      }
    });
  });

  it('does not blame the next test', () => {
    // the attempts of the tests above are gone, otherwise this one fails in afterEach
    expect(process.env.NO_NETWORK_GUARD).toBe('on');
  });
});
