import { z } from 'zod';
import type { ConventionCandidate, ConventionStatus } from '@devdigest/shared';
import {
  MAX_CANDIDATES,
  MAX_FILE_CHARS,
  MAX_FILE_LINES,
  MIN_SNIPPET_CHARS,
} from './constants.js';

/**
 * Conventions domain: pure rules for building the model input, checking the
 * model's evidence against real file content, dedupe and ordering. No I/O.
 */

/** What the model returns (one structured call per extraction run). */
export const ConventionExtraction = z.object({
  candidates: z
    .array(
      z.object({
        rule: z.string().min(1),
        evidence_path: z.string().min(1),
        evidence_snippet: z.string().min(1),
        confidence: z.number().min(0).max(1),
      }),
    )
    .max(MAX_CANDIDATES * 2),
});
export type ConventionExtraction = z.infer<typeof ConventionExtraction>;
export type RawCandidate = ConventionExtraction['candidates'][number];

/** A file the code picked for the model, with its (full) content. */
export interface SampleFile {
  path: string;
  content: string;
}

/** A candidate whose evidence was found in a sampled file. */
export interface GroundedCandidate {
  rule: string;
  evidencePath: string;
  /** The real file lines (start..end), not the model's copy. */
  evidenceSnippet: string;
  startLine: number;
  endLine: number;
  confidence: number;
}

const collapse = (line: string): string => line.trim().replace(/\s+/g, ' ');

/**
 * Find `snippet` in `content`, comparing line by line with whitespace collapsed
 * and blank lines ignored on both sides. Returns the 1-based line range in the
 * file, or null when the snippet is not there (or is too short to be evidence).
 */
export function locateSnippet(
  content: string,
  snippet: string,
): { startLine: number; endLine: number } | null {
  const needle = snippet.split(/\r?\n/).map(collapse).filter(Boolean);
  if (needle.length === 0 || needle.join('').length < MIN_SNIPPET_CHARS) return null;
  const hay = content
    .split(/\r?\n/)
    .map((text, i) => ({ text: collapse(text), line: i + 1 }))
    .filter((l) => l.text.length > 0);
  for (let i = 0; i + needle.length <= hay.length; i++) {
    let ok = true;
    for (let j = 0; j < needle.length; j++) {
      if (hay[i + j]!.text !== needle[j]) {
        ok = false;
        break;
      }
    }
    if (ok) return { startLine: hay[i]!.line, endLine: hay[i + needle.length - 1]!.line };
  }
  return null;
}

/** The verbatim lines `startLine..endLine` (1-based, inclusive) of `content`. */
export function sliceLines(content: string, startLine: number, endLine: number): string {
  return content
    .split(/\r?\n/)
    .slice(startLine - 1, endLine)
    .join('\n');
}

/** Rule text normalized for duplicate detection (case, punctuation, spacing). */
export function normalizeRule(rule: string): string {
  return rule
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Cap a file for the prompt at MAX_FILE_LINES / MAX_FILE_CHARS. */
export function truncateForPrompt(content: string): string {
  let out = content.split(/\r?\n/).slice(0, MAX_FILE_LINES).join('\n');
  if (out.length > MAX_FILE_CHARS) out = out.slice(0, MAX_FILE_CHARS);
  return out.length < content.length ? `${out}\n[… truncated]` : out;
}

/** The user message: every sampled file inside an untrusted <file> block. */
export function buildExtractionUserMessage(repoName: string, files: SampleFile[]): string {
  const blocks = files.map(
    (f) => `<file path="${f.path}">\n${truncateForPrompt(f.content)}\n</file>`,
  );
  return [
    `Repository: ${repoName}`,
    `Sampled files (${files.length}), chosen by code: repo config files + the most central source files.`,
    '',
    ...blocks,
    '',
    'Extract the conventions this team follows. Copy evidence snippets verbatim.',
  ].join('\n');
}

/** An already decided (accepted / rejected) convention, for re-scan dedupe. */
export interface DecidedConvention {
  rule: string;
  evidencePath: string | null;
  startLine: number | null;
  endLine: number | null;
}

/** Same file and overlapping line ranges. */
function sameEvidence(c: GroundedCandidate, d: DecidedConvention): boolean {
  if (d.evidencePath !== c.evidencePath || d.startLine == null || d.endLine == null) return false;
  return c.startLine <= d.endLine && d.startLine <= c.endLine;
}

/**
 * The evidence gate. Keeps a candidate only when its file is one of the sampled
 * files AND its snippet is found in that file's content. Also drops duplicates —
 * within the batch (same normalized rule) and against `decided` (already
 * accepted / rejected): same normalized rule, or the same evidence location
 * (catches a rule the user has since edited). Returns kept + drop count.
 */
export function groundCandidates(
  raw: RawCandidate[],
  files: SampleFile[],
  decided: DecidedConvention[] = [],
): { kept: GroundedCandidate[]; dropped: number } {
  const byPath = new Map(files.map((f) => [f.path, f.content]));
  const seen = new Set(decided.map((d) => normalizeRule(d.rule)));
  const kept: GroundedCandidate[] = [];
  for (const c of raw) {
    if (kept.length >= MAX_CANDIDATES) break;
    const path = c.evidence_path.trim().replace(/^\.\//, '');
    const content = byPath.get(path);
    if (content === undefined) continue;
    const where = locateSnippet(content, c.evidence_snippet);
    if (!where) continue;
    const rule = c.rule.trim();
    const key = normalizeRule(rule);
    if (!key || seen.has(key)) continue;
    const grounded: GroundedCandidate = {
      rule,
      evidencePath: path,
      evidenceSnippet: sliceLines(content, where.startLine, where.endLine),
      startLine: where.startLine,
      endLine: where.endLine,
      confidence: c.confidence,
    };
    if (decided.some((d) => sameEvidence(grounded, d))) continue;
    seen.add(key);
    kept.push(grounded);
  }
  return { kept, dropped: raw.length - kept.length };
}

const STATUS_ORDER: Record<ConventionStatus, number> = { accepted: 0, pending: 1, rejected: 2 };

/** List order: accepted, pending, rejected; then confidence high → low. */
export function sortConventions(items: ConventionCandidate[]): ConventionCandidate[] {
  return [...items].sort(
    (a, b) =>
      STATUS_ORDER[a.status ?? 'pending'] - STATUS_ORDER[b.status ?? 'pending'] ||
      b.confidence - a.confidence,
  );
}
