import { describe, it, expect } from 'vitest';
import { crc32, deflateRawSync } from 'node:zlib';
import { SkillName } from '@devdigest/shared';
import { AppError } from '../src/platform/errors.js';
import {
  firstParagraph,
  parseFrontmatter,
  parseSkillImport,
  previewFromMarkdown,
} from '../src/modules/skills/import.js';
import { listZipEntries, readZipEntry } from '../src/modules/skills/zip.js';
import { isVersionedChange, slugifySkillName } from '../src/modules/skills/helpers.js';

// ---- tiny ZIP builder (hand-written headers) -----------------------------

interface FakeEntry {
  name: string;
  data: Buffer | string;
  method?: 0 | 8;
  flags?: number;
  /** Override the declared uncompressed size (to simulate lying headers). */
  declaredSize?: number;
}

function buildZip(entries: FakeEntry[], opts: { zip64Locator?: boolean; totalEntries?: number } = {}): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const raw = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, 'utf8');
    const method = e.method ?? 8;
    const comp = method === 8 ? deflateRawSync(raw) : raw;
    const name = Buffer.from(e.name, 'utf8');
    const crc = crc32(raw) >>> 0;
    const size = e.declaredSize ?? raw.length;

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(e.flags ?? 0, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(size, 22);
    lh.writeUInt16LE(name.length, 26);
    lh.writeUInt16LE(0, 28);
    locals.push(lh, name, comp);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(e.flags ?? 0, 8);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(size, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, name);
    offset += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const parts = [...locals, cd];
  if (opts.zip64Locator) {
    const loc = Buffer.alloc(20);
    loc.writeUInt32LE(0x07064b50, 0);
    parts.push(loc);
  }
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  const n = opts.totalEntries ?? entries.length;
  eocd.writeUInt16LE(n, 8);
  eocd.writeUInt16LE(n, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  parts.push(eocd);
  return Buffer.concat(parts);
}

const b64 = (b: Buffer | string) => (Buffer.isBuffer(b) ? b : Buffer.from(b)).toString('base64');

function expectAppError(fn: () => unknown, code: string, status?: number) {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe(code);
    if (status) expect((err as AppError).statusCode).toBe(status);
    return;
  }
  throw new Error(`expected AppError ${code}`);
}

const SKILL_MD = `---
name: flaky-tests
description: "Flag tests that depend on timing or order."
type: rubric
---
# Flaky tests

Look for sleeps.
`;

// ---- frontmatter ------------------------------------------------------------

describe('parseFrontmatter', () => {
  it('reads simple key: value lines with quoted values', () => {
    const fm = parseFrontmatter(
      `---\r\nname: 'a-b'\r\ndescription: "x: y"\r\n# comment\r\nlist:\r\n  - z\r\n---\r\nbody`,
    );
    expect(fm.hasFrontmatter).toBe(true);
    expect(fm.data).toMatchObject({ name: 'a-b', description: 'x: y', list: '' });
    expect(fm.body).toBe('body');
  });

  it('treats a file without fences (or without a closing fence) as body only', () => {
    expect(parseFrontmatter('# Title\ntext').hasFrontmatter).toBe(false);
    const open = parseFrontmatter('---\nname: x\nno close');
    expect(open.hasFrontmatter).toBe(false);
    expect(open.body).toContain('name: x');
  });

  it('firstParagraph skips headings and code, strips inline markup', () => {
    expect(firstParagraph('# H\n\n```\ncode\n```\nUse **bold** and [link](x)\nnext line\n\nsecond')).toBe(
      'Use bold and link next line',
    );
  });
});

describe('previewFromMarkdown', () => {
  it('uses frontmatter fields with no warnings', () => {
    const p = previewFromMarkdown(SKILL_MD, { sourceFile: 'x.md', nameHint: 'x' });
    expect(p).toMatchObject({
      name: 'flaky-tests',
      description: 'Flag tests that depend on timing or order.',
      type: 'rubric',
      source_file: 'x.md',
      ignored_files: [],
      warnings: [],
    });
    expect(p.body.startsWith('# Flaky tests')).toBe(true);
  });

  it('falls back: name from file name, description from first paragraph, unknown type → custom', () => {
    const p = previewFromMarkdown('---\ntype: weird\n---\n# T\n\nFirst para.\n\nMore.', {
      sourceFile: 'My Cool_Skill.md',
      nameHint: 'My Cool_Skill',
    });
    expect(p.name).toBe('my-cool-skill');
    expect(p.description).toBe('First para.');
    expect(p.type).toBe('custom');
    expect(p.warnings).toHaveLength(3);
  });

  it('slugifies a non-kebab frontmatter name with a warning; empty body → 422', () => {
    const p = previewFromMarkdown('---\nname: No Then Chains!\ndescription: d\n---\nbody', {
      sourceFile: 'a.md',
      nameHint: 'a',
    });
    expect(p.name).toBe('no-then-chains');
    expect(p.warnings[0]).toMatch(/not kebab-case/);
    expectAppError(
      () => previewFromMarkdown('---\nname: a\n---\n  \n', { sourceFile: 'a.md', nameHint: 'a' }),
      'empty_skill',
      422,
    );
  });
});

// ---- slug -----------------------------------------------------------------

describe('skill name slug', () => {
  it('SkillName contract accepts kebab-case only, max 64', () => {
    expect(SkillName.safeParse('no-then-chains').success).toBe(true);
    expect(SkillName.safeParse('a1-b2').success).toBe(true);
    for (const bad of ['No-Caps', 'double--dash', '-lead', 'trail-', 'sp ace', 'snake_case', '', 'a'.repeat(65)]) {
      expect(SkillName.safeParse(bad).success).toBe(false);
    }
  });

  it('slugifySkillName always yields a valid SkillName (or empty)', () => {
    for (const raw of ['Héllo  Wörld', '__x__', 'A'.repeat(100), 'a-'.repeat(40), 'ÿ']) {
      const s = slugifySkillName(raw);
      if (s) expect(SkillName.safeParse(s).success).toBe(true);
    }
    expect(slugifySkillName('!!!')).toBe('');
  });

  it('isVersionedChange for a different name, description, type or body only', () => {
    const cur = { name: 'n', description: 'd', type: 'custom', body: 'a' };
    expect(isVersionedChange(cur, { body: 'b' })).toBe(true);
    expect(isVersionedChange(cur, { name: 'm' })).toBe(true);
    expect(isVersionedChange(cur, { description: 'e' })).toBe(true);
    expect(isVersionedChange(cur, { type: 'security' })).toBe(true);
    expect(isVersionedChange(cur, { body: 'a', name: 'n' })).toBe(false);
    expect(isVersionedChange(cur, {})).toBe(false);
  });
});

// ---- zip reader -------------------------------------------------------------

describe('zip reader', () => {
  it('reads stored and deflate entries', () => {
    const zip = buildZip([
      { name: 'a.txt', data: 'stored text', method: 0 },
      { name: 'b.txt', data: 'deflated '.repeat(50), method: 8 },
    ]);
    const entries = listZipEntries(zip);
    expect(entries.map((e) => e.name)).toEqual(['a.txt', 'b.txt']);
    expect(readZipEntry(zip, entries[0]!).toString()).toBe('stored text');
    expect(readZipEntry(zip, entries[1]!).toString()).toBe('deflated '.repeat(50));
  });

  it('rejects encrypted entries', () => {
    expectAppError(
      () => listZipEntries(buildZip([{ name: 'SKILL.md', data: 'x', flags: 1 }])),
      'encrypted_archive',
      422,
    );
  });

  it('rejects zip64 and garbage', () => {
    expectAppError(
      () => listZipEntries(buildZip([{ name: 'a.md', data: 'x' }], { zip64Locator: true })),
      'unsupported_archive',
    );
    expectAppError(() => listZipEntries(Buffer.from('not a zip at all, sorry')), 'invalid_archive');
  });

  it('enforces entry-count, per-entry and total size limits', () => {
    const many = Array.from({ length: 201 }, (_, i) => ({ name: `f${i}.txt`, data: 'x' }));
    expectAppError(() => listZipEntries(buildZip(many)), 'archive_too_large', 413);

    expectAppError(
      () => listZipEntries(buildZip([{ name: 'big.txt', data: Buffer.alloc(1_048_577) }])),
      'archive_too_large',
      413,
    );

    const six = Array.from({ length: 6 }, (_, i) => ({ name: `p${i}.bin`, data: Buffer.alloc(1_000_000) }));
    expectAppError(() => listZipEntries(buildZip(six)), 'archive_too_large', 413);
  });

  it('caps inflate output even when the declared size lies (bomb)', () => {
    // 2 MB of zeros deflates to a few KB; header claims 10 bytes.
    const zip = buildZip([{ name: 'SKILL.md', data: Buffer.alloc(2 * 1_048_576), declaredSize: 10 }]);
    const [entry] = listZipEntries(zip);
    expectAppError(() => readZipEntry(zip, entry!), 'archive_too_large', 413);
  });
});

// ---- parseSkillImport ------------------------------------------------------

describe('parseSkillImport', () => {
  it('.md upload → preview', () => {
    const p = parseSkillImport('flaky-tests.md', b64(SKILL_MD));
    expect(p.name).toBe('flaky-tests');
    expect(p.source_file).toBe('flaky-tests.md');
  });

  it('.zip: picks the shortest SKILL.md, lists scripts as ignored, warns on extra .md', () => {
    const zip = buildZip([
      { name: 'pkg/', data: '', method: 0 },
      { name: 'pkg/deep/SKILL.md', data: '---\nname: deep\n---\nnope' },
      { name: 'pkg/skill.md', data: '---\ndescription: d\n---\nThe body', method: 0 },
      { name: 'pkg/scripts/run.sh', data: '#!/bin/sh\nrm -rf /\n' },
      { name: 'pkg/README.md', data: 'readme' },
      { name: 'pkg/bin/tool', data: Buffer.from([0, 1, 2, 3]), method: 0 },
    ]);
    const p = parseSkillImport('bundle.zip', b64(zip));
    expect(p.source_file).toBe('pkg/skill.md');
    expect(p.name).toBe('pkg'); // from the folder holding SKILL.md
    expect(p.body).toBe('The body');
    expect(p.ignored_files).toEqual([
      'pkg/deep/SKILL.md',
      'pkg/scripts/run.sh',
      'pkg/README.md',
      'pkg/bin/tool',
    ]);
    expect(p.warnings.some((w) => w.includes('pkg/README.md'))).toBe(true);
  });

  it('.zip with a single non-SKILL markdown uses it', () => {
    const zip = buildZip([
      { name: 'flaky.md', data: '---\ndescription: d\n---\nbody' },
      { name: 'run.py', data: 'print(1)' },
    ]);
    const p = parseSkillImport('x.zip', b64(zip));
    expect(p.name).toBe('flaky');
    expect(p.ignored_files).toEqual(['run.py']);
  });

  it('.zip without usable markdown → 422 no_skill_markdown', () => {
    expectAppError(
      () => parseSkillImport('x.zip', b64(buildZip([{ name: 'run.sh', data: 'echo' }]))),
      'no_skill_markdown',
      422,
    );
    expectAppError(
      () =>
        parseSkillImport(
          'x.zip',
          b64(buildZip([{ name: 'a.md', data: 'a' }, { name: 'b.md', data: 'b' }])),
        ),
      'no_skill_markdown',
    );
  });

  it('rejects unknown extensions, NUL bytes, invalid UTF-8, bad base64, > 1 MB', () => {
    expectAppError(() => parseSkillImport('x.txt', b64('hi')), 'unsupported_file', 422);
    expectAppError(() => parseSkillImport('x.md', b64('a\u0000b')), 'not_text', 422);
    expectAppError(() => parseSkillImport('x.md', b64(Buffer.from([0xff, 0xfe, 0x41]))), 'not_text');
    expectAppError(() => parseSkillImport('x.md', 'not*base64!'), 'invalid_base64', 422);
    expectAppError(
      () => parseSkillImport('x.md', b64(Buffer.alloc(1_048_577, 0x61))),
      'file_too_large',
      413,
    );
  });
});
