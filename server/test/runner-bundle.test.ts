import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { NodeRunnerBundle } from '../src/adapters/runner-bundle/index.js';

/** The port around the built runner, with small scripts in place of the real bundle. */

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'runner bundle-'));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

let n = 0;
async function script(body: string): Promise<string> {
  const file = path.join(dir, `script-${(n += 1)}.mjs`);
  await writeFile(file, body);
  return file;
}
const READ = `let text = ''; for await (const c of process.stdin) text += c;`;

describe('NodeRunnerBundle.read', () => {
  it('gives the text and its size in bytes; null when it is not built', async () => {
    const file = await script('// ї');
    expect(await new NodeRunnerBundle(file).read()).toEqual({ contents: '// ї', size: 5 });
    expect(await new NodeRunnerBundle(path.join(dir, 'missing.js')).read()).toBeNull();
  });
});

describe('NodeRunnerBundle.checkWorkflow', () => {
  it('passes the whole text on stdin with the command and without the environment', async () => {
    process.env.CI_TEST_KEY = 'SECRET-MARKER';
    const file = await script(
      `${READ} console.log(process.argv[2], text.length, 'CI_TEST_KEY' in process.env, 'PATH' in process.env); process.exitCode = 2;`,
    );
    const res = await new NodeRunnerBundle(file).checkWorkflow('x'.repeat(200_000));
    delete process.env.CI_TEST_KEY;
    expect(res).toEqual({ ok: false, reason: 'check-workflow 200000 false false' });
  });

  it('exit 0 = accepted, 2 = refused with the reason', async () => {
    const accept = await script(READ);
    expect(await new NodeRunnerBundle(accept).checkWorkflow('on: push')).toEqual({ ok: true });
    const refuse = await script(`${READ} console.log('bad: ' + text); process.exitCode = 2;`);
    expect(await new NodeRunnerBundle(refuse).checkWorkflow('a')).toEqual({ ok: false, reason: 'bad: a' });
  });

  it('anything else = it could not check: another code, no file, a hang, an early end', async () => {
    const cant = { ok: false, reason: null };
    const old = await script(`console.log('FAILED'); process.exit(1);`);
    expect(await new NodeRunnerBundle(old).checkWorkflow('x'.repeat(500_000))).toEqual(cant);
    expect(await new NodeRunnerBundle(path.join(dir, 'missing.js')).checkWorkflow('a')).toEqual(cant);
    const hang = await script(`setInterval(() => {}, 1000);`);
    expect(await new NodeRunnerBundle(hang, 300).checkWorkflow('a')).toEqual(cant);
  });
});
