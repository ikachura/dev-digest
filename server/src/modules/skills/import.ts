import { SkillType, type SkillImportPreview } from '@devdigest/shared';
import { AppError } from '../../platform/errors.js';
import {
  MAX_IMPORT_BYTES,
  SKILL_BODY_MAX,
  SKILL_DESCRIPTION_MAX,
  SkillErrorCode,
} from './constants.js';
import { isValidSkillName, toSkillNameOrFallback } from './helpers.js';
import { listZipEntries, readZipEntry, type ZipEntry } from './zip.js';
import { scanSkillBody } from './injection.domain.js';

/**
 * Skill import parsing — pure (no DB, no disk). Turns an uploaded `.md` or
 * `.zip` into a `SkillImportPreview`. Nothing is persisted here: saving is a
 * normal `POST /skills` after the user confirms the preview.
 */

export interface Frontmatter {
  data: Record<string, string>;
  body: string;
  hasFrontmatter: boolean;
}

/** Strip one pair of matching surrounding quotes. */
function unquote(v: string): string {
  if (v.length >= 2) {
    const q = v[0];
    if ((q === '"' || q === "'") && v[v.length - 1] === q) return v.slice(1, -1);
  }
  return v;
}

/**
 * Parse optional YAML-ish frontmatter: simple `key: value` lines between `---`
 * fences at the very top of the file. Quoted values are unquoted; other lines
 * (comments, lists, nested YAML) are ignored. No closing fence → no frontmatter.
 */
export function parseFrontmatter(text: string): Frontmatter {
  const src = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const lines = src.split('\n');
  if (lines[0]?.trim() !== '---') return { data: {}, body: src, hasFrontmatter: false };
  const close = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
  if (close === -1) return { data: {}, body: src, hasFrontmatter: false };

  const data: Record<string, string> = {};
  for (const line of lines.slice(1, close)) {
    const m = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    const value = unquote(m[2]!.trim()).trim();
    if (!(key in data)) data[key] = value;
  }
  return { data, body: lines.slice(close + 1).join('\n'), hasFrontmatter: true };
}

/**
 * First prose paragraph of a markdown body: skips headings, code fences, blank
 * lines; joins the paragraph's lines; strips simple inline markup.
 */
export function firstParagraph(body: string): string {
  const lines = body.split('\n');
  const para: string[] = [];
  let inFence = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('```') || line.startsWith('~~~')) {
      if (para.length) break;
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (!line) {
      if (para.length) break;
      continue;
    }
    if (/^#{1,6}\s/.test(line) || /^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      if (para.length) break;
      continue;
    }
    para.push(line.replace(/^>\s?/, '').replace(/^[-*+]\s+/, ''));
  }
  return para
    .join(' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Last path segment (handles both separators). */
function basename(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? '';
}

/** Second-to-last path segment ('' when there is none). */
function parentDir(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.length >= 2 ? parts[parts.length - 2]! : '';
}

function stripExt(name: string): string {
  return name.replace(/\.[^.]+$/, '');
}

function extOf(name: string): string {
  const m = /\.([^.]+)$/.exec(name);
  return m ? m[1]!.toLowerCase() : '';
}

/** Display-safe path (no control characters). */
function safePath(p: string): string {
  return p.replace(/[\u0000-\u001f\u007f]/g, '');
}

/**
 * Decode the base64 upload. Rejects malformed base64 (422) and anything over
 * 1 MB decoded (413).
 */
export function decodeBase64(content: string): Buffer {
  const compact = content.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(compact) || compact.length % 4 === 1) {
    throw new AppError(SkillErrorCode.invalidBase64, 'File content is not valid base64', 422);
  }
  const buf = Buffer.from(compact, 'base64');
  if (buf.length > MAX_IMPORT_BYTES) {
    throw new AppError(
      SkillErrorCode.fileTooLarge,
      `File is larger than ${MAX_IMPORT_BYTES} bytes`,
      413,
    );
  }
  return buf;
}

/** Strict UTF-8 decode; invalid sequences or NUL bytes → 422 `not_text`. */
export function decodeText(buf: Buffer, label: string): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    throw new AppError(SkillErrorCode.notText, `"${label}" is not UTF-8 text`, 422);
  }
  if (text.includes('\u0000')) {
    throw new AppError(SkillErrorCode.notText, `"${label}" contains NUL bytes`, 422);
  }
  return text;
}

/**
 * Build a preview from markdown text. `nameHint` is used when the frontmatter
 * has no usable `name` (file name, or the folder holding SKILL.md).
 */
export function previewFromMarkdown(
  text: string,
  opts: { sourceFile: string; nameHint: string; ignoredFiles?: string[]; warnings?: string[] },
): SkillImportPreview {
  const warnings = [...(opts.warnings ?? [])];
  const { data, body: rawBody } = parseFrontmatter(text);
  const body = rawBody.trim();
  if (!body) {
    throw new AppError(SkillErrorCode.emptySkill, 'The skill markdown has no body', 422);
  }

  // name
  let name: string;
  const fmName = data.name?.trim() ?? '';
  if (fmName && isValidSkillName(fmName)) {
    name = fmName;
  } else if (fmName) {
    name = toSkillNameOrFallback(fmName);
    warnings.push(`Frontmatter name "${fmName}" is not kebab-case; using "${name}".`);
  } else {
    name = toSkillNameOrFallback(opts.nameHint);
    warnings.push(`No name in frontmatter; using "${name}" from the file name.`);
  }

  // description
  let description = data.description?.trim() ?? '';
  if (!description) {
    description = firstParagraph(body);
    warnings.push(
      description
        ? 'No description in frontmatter; using the first paragraph.'
        : 'No description found; add one before saving.',
    );
  }
  if (description.length > SKILL_DESCRIPTION_MAX) {
    description = description.slice(0, SKILL_DESCRIPTION_MAX).trimEnd();
    warnings.push(`Description truncated to ${SKILL_DESCRIPTION_MAX} characters.`);
  }

  // type
  let type: SkillType = 'custom';
  const fmType = data.type?.trim().toLowerCase() ?? '';
  if (fmType) {
    const parsed = SkillType.safeParse(fmType);
    if (parsed.success) type = parsed.data;
    else warnings.push(`Unknown type "${data.type}"; using "custom".`);
  }

  if (body.length > SKILL_BODY_MAX) {
    warnings.push(`Body is longer than ${SKILL_BODY_MAX} characters; shorten it before saving.`);
  }

  return {
    name,
    description,
    type,
    body,
    source_file: opts.sourceFile,
    ignored_files: opts.ignoredFiles ?? [],
    warnings,
    injection_flags: scanSkillBody(body),
  };
}

const isMarkdown = (path: string) => extOf(path) === 'md';
/** macOS resource-fork junk is never a skill candidate. */
const isJunk = (path: string) => path.startsWith('__MACOSX/') || basename(path).startsWith('._');

/**
 * Pick the skill markdown among archive entries: `SKILL.md` at any depth
 * (case-insensitive, shortest path, then lexicographic), else the only `.md`,
 * else 422 `no_skill_markdown`.
 */
export function pickSkillMarkdown(entries: ZipEntry[]): ZipEntry {
  const files = entries.filter((e) => !e.isDirectory && !isJunk(e.name));
  const skillMds = files
    .filter((e) => basename(e.name).toLowerCase() === 'skill.md')
    .sort((a, b) => a.name.length - b.name.length || a.name.localeCompare(b.name));
  if (skillMds[0]) return skillMds[0];
  const mds = files.filter((e) => isMarkdown(e.name));
  if (mds.length === 1) return mds[0]!;
  throw new AppError(
    SkillErrorCode.noSkillMarkdown,
    mds.length === 0
      ? 'The archive contains no markdown file'
      : 'The archive has several markdown files and no SKILL.md',
    422,
  );
}

/** Parse a `.zip` upload: only the chosen markdown is decompressed. */
export function previewFromZip(buf: Buffer, filename: string): SkillImportPreview {
  const entries = listZipEntries(buf);
  const chosen = pickSkillMarkdown(entries);
  const others = entries.filter((e) => !e.isDirectory && e !== chosen);
  const ignored = others.map((e) => safePath(e.name));
  const warnings: string[] = [];
  const extraMd = others.filter((e) => isMarkdown(e.name) && !isJunk(e.name));
  if (extraMd.length) {
    warnings.push(
      `Ignored other markdown files: ${extraMd.map((e) => safePath(e.name)).join(', ')}.`,
    );
  }
  const text = decodeText(readZipEntry(buf, chosen), chosen.name);
  const chosenBase = basename(chosen.name);
  const nameHint =
    chosenBase.toLowerCase() === 'skill.md'
      ? parentDir(chosen.name) || stripExt(basename(filename))
      : stripExt(chosenBase);
  return previewFromMarkdown(text, {
    sourceFile: safePath(chosen.name),
    nameHint,
    ignoredFiles: ignored,
    warnings,
  });
}

/**
 * Entry point: dispatch on the file extension. `.md` → markdown preview,
 * `.zip` → archive preview, anything else → 422 `unsupported_file`.
 */
export function parseSkillImport(filename: string, contentBase64: string): SkillImportPreview {
  const base = safePath(basename(filename));
  const ext = extOf(base);
  if (ext !== 'md' && ext !== 'zip') {
    throw new AppError(
      SkillErrorCode.unsupportedFile,
      'Only .md and .zip files can be imported',
      422,
    );
  }
  const buf = decodeBase64(contentBase64);
  if (ext === 'zip') return previewFromZip(buf, base);
  return previewFromMarkdown(decodeText(buf, base), {
    sourceFile: base,
    nameHint: stripExt(base),
  });
}
