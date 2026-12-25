import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { chmod, mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readContainedFile, readContainedFileResult } from '../src/platform/contained-read.js';
import { parseChangedFiles } from '../src/adapters/astgrep/index.js';

/**
 * S6 — a cloned repo is untrusted: a committed symlink must never let a read
 * escape the clone (into ~/.devdigest/secrets.json, .env, …).
 */
describe('readContainedFile', () => {
  let base: string;
  let clone: string;

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), 'dd-contained-'));
    clone = join(base, 'clone');
    await mkdir(join(clone, 'src'), { recursive: true });
    // Parseable TS, so a leaked read would surface as an extra symbol.
    await writeFile(join(base, 'secret.env'), 'export function leakedSecret() { return 1; }\n');
    await writeFile(join(clone, 'src', 'ok.ts'), 'export const ok = 1;\n');
    await symlink(join(base, 'secret.env'), join(clone, 'src', 'evil.ts'));
    await symlink('ok.ts', join(clone, 'src', 'alias.ts'));
    await writeFile(join(clone, 'big.txt'), 'x'.repeat(64));
  });

  afterAll(async () => {
    await rm(base, { recursive: true, force: true });
  });

  it('reads a regular file inside the clone', async () => {
    expect(await readContainedFile(clone, 'src/ok.ts')).toBe('export const ok = 1;\n');
  });

  it('follows a symlink that stays inside the clone', async () => {
    expect(await readContainedFile(clone, 'src/alias.ts')).toBe('export const ok = 1;\n');
  });

  it('refuses a symlink pointing outside the clone', async () => {
    expect(await readContainedFile(clone, 'src/evil.ts')).toBeNull();
  });

  it('refuses ../ traversal, absolute paths, directories and oversize files', async () => {
    expect(await readContainedFile(clone, '../secret.env')).toBeNull();
    expect(await readContainedFile(clone, join(base, 'secret.env'))).toBeNull();
    expect(await readContainedFile(clone, 'src')).toBeNull();
    expect(await readContainedFile(clone, 'big.txt', { maxBytes: 10 })).toBeNull();
    expect(await readContainedFile(clone, 'missing.ts')).toBeNull();
  });

  it('the diff-scoped ast-grep parse skips an escaping symlink', async () => {
    const both = await parseChangedFiles(clone, ['src/ok.ts', 'src/evil.ts']);
    const okOnly = await parseChangedFiles(clone, ['src/ok.ts']);
    expect(both.symbols).toEqual(okOnly.symbols);
    expect(JSON.stringify(both)).not.toContain('leakedSecret');
  });
});

describe('readContainedFileResult', () => {
  let base: string;
  let clone: string;

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), 'dd-contained-result-'));
    clone = join(base, 'clone');
    await mkdir(join(clone, 'docs'), { recursive: true });
    await writeFile(join(base, 'secret.md'), 'secret');
    await writeFile(join(clone, 'docs', 'a.md'), 'Привіт');
    await writeFile(join(clone, 'docs', 'ten.md'), 'x'.repeat(10));
    await symlink(join(base, 'secret.md'), join(clone, 'docs', 'evil.md'));
  });

  afterAll(async () => {
    await rm(base, { recursive: true, force: true });
  });

  it('returns the text and its size in bytes', async () => {
    expect(await readContainedFileResult(clone, 'docs/a.md')).toEqual({ ok: true, text: 'Привіт', size: 12 });
  });

  it('accepts a file of exactly maxBytes and refuses one byte more', async () => {
    expect(await readContainedFileResult(clone, 'docs/ten.md', { maxBytes: 10 })).toMatchObject({ ok: true });
    expect(await readContainedFileResult(clone, 'docs/ten.md', { maxBytes: 9 })).toEqual({
      ok: false,
      reason: 'too_large',
    });
  });

  it('answers not_found for missing files, directories and every path outside the clone', async () => {
    const paths = [
      '', 'docs/missing.md', 'docs/a.md/b.md', 'docs', '.', 'docs/a.md\0',
      '../secret.md', join(base, 'secret.md'), 'docs/evil.md',
    ];
    for (const path of paths) {
      expect(await readContainedFileResult(clone, path), path).toEqual({ ok: false, reason: 'not_found' });
    }
    expect(await readContainedFileResult(join(base, 'gone'), 'docs/a.md')).toEqual({
      ok: false,
      reason: 'not_found',
    });
  });

  it('does not reveal the size of a file outside the clone', async () => {
    expect(await readContainedFileResult(clone, 'docs/evil.md', { maxBytes: 1 })).toEqual({
      ok: false,
      reason: 'not_found',
    });
  });

  // root ignores file modes, so the read would succeed there.
  it.skipIf(process.getuid?.() === 0)('answers unreadable when the file exists but cannot be read', async () => {
    const file = join(clone, 'docs', 'locked.md');
    await writeFile(file, 'locked');
    await chmod(file, 0o000);
    expect(await readContainedFileResult(clone, 'docs/locked.md')).toEqual({ ok: false, reason: 'unreadable' });
  });
});
