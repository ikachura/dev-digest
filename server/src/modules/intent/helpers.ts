import { z } from 'zod';
import type { Intent, IntentConfidence, IntentSource } from '@devdigest/shared';
import { IntentRiskKind } from '@devdigest/shared';
import { wrapUntrusted } from '@devdigest/reviewer-core';
import {
  MAX_COMMIT_LINE_CHARS,
  MAX_COMMIT_MESSAGES,
  MAX_COMMITS_BLOCK_CHARS,
  MAX_FILES_BLOCK_CHARS,
  MAX_FILES_LISTED,
  MAX_INPUT_CHARS,
  MAX_INTENT_CHARS,
  MAX_RISK_AREAS,
  MAX_SCOPE_ITEMS,
  MAX_SOURCE_CHARS,
  MAX_UNEXPLAINED_FILES,
  TRUNCATED_MARKER,
} from './constants.js';

/**
 * Intent domain: the model schema, source budget, prompt builder, the code gate
 * over the model's answer, and the cache key. Pure — no I/O (D8–D11, D15).
 */

/**
 * What the model returns (one structured call per compute). Deliberately
 * lenient on lengths: strict json_schema mode can't express every cap, and a
 * schema failure would waste the call — `applyIntentGate` enforces the caps.
 */
export const IntentExtraction = z.object({
  intent: z.string().min(1),
  in_scope: z.array(z.string()).max(MAX_SCOPE_ITEMS * 2),
  out_of_scope: z.array(z.string()).max(MAX_SCOPE_ITEMS * 2),
  risk_areas: z
    .array(z.object({ label: z.string(), kind: IntentRiskKind }))
    .max(MAX_RISK_AREAS * 2),
  basis: z.enum(['stated', 'inferred']),
  confidence: z.enum(['high', 'medium', 'low']),
  // No max: a long list must not fail the call; applyIntentGate keeps MAX_UNEXPLAINED_FILES.
  unexplained_files: z.array(z.string()),
});
export type IntentExtraction = z.infer<typeof IntentExtraction>;

/** A source plus its text (null when it could not be read). Text never leaves the server. */
export type ResolvedSource = IntentSource & { text: string | null };

/** Source kinds that come from links in the body (issues + docs). */
const LINKED_KINDS = new Set<IntentSource['kind']>(['issue', 'repo_doc', 'external_doc']);
const isLinked = (s: IntentSource): boolean => LINKED_KINDS.has(s.kind);
const isRead = (s: IntentSource): boolean => s.status === 'used' || s.status === 'truncated';

/** Cut `text` at `max` chars and append the `[truncated]` marker when cut. */
export function truncateText(text: string, max: number): { text: string; truncated: boolean } {
  if (text.length <= max) return { text, truncated: false };
  return { text: `${text.slice(0, Math.max(0, max))}${TRUNCATED_MARKER}`, truncated: true };
}

/**
 * Apply the per-source cap (MAX_SOURCE_CHARS) and a shared `total` budget, in
 * order. A cut source becomes `truncated`; one that no longer fits at all keeps
 * no text (status `truncated`, chars 0, note). `chars` = kept text length
 * (without the marker). Sources without text pass through unchanged.
 */
export function applyBudget(sources: ResolvedSource[], total: number): ResolvedSource[] {
  let left = Math.max(0, total);
  return sources.map((s) => {
    if (s.text === null || !isRead(s)) return s;
    const original = s.text.length;
    const cap = Math.min(MAX_SOURCE_CHARS, left);
    if (cap <= 0 && original > 0) {
      return {
        ...s,
        text: null,
        status: 'truncated',
        chars: 0,
        note: `dropped: over the ${total}-char total budget (${original} chars)`,
      };
    }
    const cut = truncateText(s.text, cap);
    const kept = cut.truncated ? cap : original;
    left -= kept;
    if (!cut.truncated) return { ...s, chars: kept };
    return {
      ...s,
      text: cut.text,
      status: 'truncated',
      chars: kept,
      note: s.note ?? `cut from ${original} chars`,
    };
  });
}

/**
 * Rebuild a file's content from its PR patch when the file was ADDED in the PR
 * (single hunk `@@ -0,0 +1,N @@`, every line `+`). Anything else (modified
 * file, several hunks, line count mismatch) → null.
 */
export function contentFromAddedPatch(patch: string): string | null {
  if (!patch) return null;
  const lines = patch.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const header = /^@@ -0,0 \+1(?:,(\d+))? @@/.exec(lines[0] ?? '');
  if (!header) return null;
  const expected = header[1] === undefined ? 1 : Number(header[1]);
  const out: string[] = [];
  for (const line of lines.slice(1)) {
    if (line.startsWith('+')) out.push(line.slice(1));
    else if (line.startsWith('\\')) continue; // "\ No newline at end of file"
    else return null;
  }
  if (out.length !== expected) return null;
  return out.join('\n');
}

/** Remove `<tag …>…</tag>` blocks (case-insensitive) with an indexOf scan — linear, no regex backtracking. */
function removeBlocks(html: string, tag: string): string {
  const lower = html.toLowerCase();
  const open = `<${tag}`;
  const close = `</${tag}`;
  let out = '';
  let pos = 0;
  for (;;) {
    let start = lower.indexOf(open, pos);
    // require a tag boundary: "<script>" / "<script " but not "<scripts"
    while (start !== -1 && /[a-z0-9-]/.test(lower[start + open.length] ?? '')) {
      start = lower.indexOf(open, start + open.length);
    }
    if (start === -1) return out + html.slice(pos);
    out += `${html.slice(pos, start)} `;
    const end = lower.indexOf(close, start + open.length);
    if (end === -1) return out; // unclosed → drop the rest
    const gt = lower.indexOf('>', end);
    pos = gt === -1 ? html.length : gt + 1;
  }
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (m, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
    }
    return ENTITIES[code.toLowerCase()] ?? m;
  });
}

/**
 * HTML page → readable plain text: drops script/style/noscript/template/svg/head
 * blocks and comments, turns block ends into newlines, strips tags, decodes
 * common entities, collapses whitespace.
 */
export function htmlToText(html: string): string {
  let s = html.replace(/<!--[\s\S]*?-->/g, ' ');
  for (const tag of ['script', 'style', 'noscript', 'template', 'svg', 'head']) {
    s = removeBlocks(s, tag);
  }
  s = s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li\b[^<>]*>/gi, '\n- ')
    .replace(/<\/(?:p|div|li|h[1-6]|tr|ul|ol|table|section|article|header|footer|pre|blockquote)\s*>/gi, '\n')
    .replace(/<[^<>]*>/g, ' ');
  s = decodeEntities(s);
  return s
    .split('\n')
    .map((l) => l.replace(/[ \t\f\v\r ]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** A label safe to put in `<untrusted source="…">`. */
const safeLabel = (s: string): string => s.replace(/["<>\n\r]/g, '_').slice(0, 200);

export interface IntentPromptInput {
  title: string;
  branch: string;
  body: string | null;
  commits: string[];
  files: { path: string; additions: number; deletions: number }[];
  sources: ResolvedSource[];
}

function commitsBlock(commits: string[]): string {
  const lines: string[] = [];
  let used = 0;
  for (const c of commits.slice(0, MAX_COMMIT_MESSAGES)) {
    const first = (c.split('\n', 1)[0] ?? '').trim().slice(0, MAX_COMMIT_LINE_CHARS);
    if (!first) continue;
    const line = `- ${first}`;
    if (used + line.length > MAX_COMMITS_BLOCK_CHARS) break;
    lines.push(line);
    used += line.length + 1;
  }
  const hidden = commits.length - lines.length;
  if (hidden > 0) lines.push(`… and ${hidden} more`);
  return lines.join('\n');
}

function filesBlock(files: IntentPromptInput['files']): string {
  const lines: string[] = [];
  let used = 0;
  for (const f of files.slice(0, MAX_FILES_LISTED)) {
    const line = `${f.path} (+${f.additions} -${f.deletions})`;
    if (used + line.length > MAX_FILES_BLOCK_CHARS) break;
    lines.push(line);
    used += line.length + 1;
  }
  const hidden = files.length - lines.length;
  if (hidden > 0) lines.push(`… and ${hidden} more`);
  return lines.join('\n');
}

/**
 * The user message for the intent model. Every author- or third-party-derived
 * part goes through `wrapUntrusted`. The description comes from the budgeted
 * `description` source when present (else the body, capped). Linked sources
 * (issues, docs) follow, each with kind/ref/status; the whole message stays
 * within MAX_INPUT_CHARS.
 */
export function buildIntentUserMessage(input: IntentPromptInput): string {
  const described = input.sources.find((s) => s.kind === 'description' && s.text !== null);
  const bodyText =
    described?.text ?? (input.body?.trim() ? truncateText(input.body, MAX_SOURCE_CHARS).text : null);

  const head: string[] = [
    'Work out the intent of this pull request.',
    '',
    `## Title\n${wrapUntrusted('pr-title', input.title.slice(0, 500))}`,
    `## Branch\n${wrapUntrusted('pr-branch', input.branch.slice(0, 200))}`,
    bodyText
      ? `## Description\n${wrapUntrusted('pr-description', bodyText)}`
      : '## Description\n(empty)',
    input.commits.length > 0
      ? `## Commit messages (${input.commits.length})\n${wrapUntrusted('commits', commitsBlock(input.commits))}`
      : '## Commit messages\n(none)',
    `## Changed files (${input.files.length})\n${wrapUntrusted('changed-files', filesBlock(input.files))}`,
  ];
  const tail = [
    '',
    'Answer in English. Copy unexplained file paths exactly from the changed-file list.',
  ].join('\n');

  const linked = input.sources.filter(isLinked);
  const parts = [...head];
  if (linked.length > 0) {
    let left = MAX_INPUT_CHARS - head.join('\n\n').length - tail.length - 200;
    const blocks: string[] = [];
    for (const s of linked) {
      const header = `Source: ${s.kind} ${s.ref} — ${s.status}${s.via ? ` (${s.via})` : ''}`;
      if (s.text === null || !isRead(s)) {
        blocks.push(`${header}\n(not available)`);
        continue;
      }
      const room = left - header.length - 64;
      if (room <= 0) {
        blocks.push(`${header}\n(omitted: prompt budget exhausted)`);
        continue;
      }
      const text = truncateText(s.text, room).text;
      const block = `${header}\n${wrapUntrusted(safeLabel(`${s.kind}:${s.ref}`), text)}`;
      left -= block.length;
      blocks.push(block);
    }
    parts.push(`## Linked issues and documents (${linked.length})\n${blocks.join('\n\n')}`);
  }
  return `${parts.join('\n\n')}\n${tail}`;
}

const CONFIDENCE_RANK: Record<IntentConfidence, number> = { low: 0, medium: 1, high: 2 };
const atMost = (c: IntentConfidence, cap: IntentConfidence): IntentConfidence =>
  CONFIDENCE_RANK[c] > CONFIDENCE_RANK[cap] ? cap : c;

const cleanList = (items: string[], max: number): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const v = raw.trim();
    if (!v || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
    if (out.length >= max) break;
  }
  return out;
};

const normPath = (p: string): string => p.trim().replace(/^\.\//, '');

export interface IntentGateContext {
  body: string | null;
  sources: IntentSource[];
  changedFiles: string[];
}

/**
 * The code gate over the model's answer (D11), in order:
 * 1. no description, issue or doc text → basis `inferred`;
 * 2. `inferred` → confidence at most medium;
 * 3. a linked doc or issue that was not read → at most medium;
 * 4. empty body and no read issue/doc → `low`;
 * 5. `unexplained_files` kept only when they are real changed paths;
 * 6. strings trimmed, empty items dropped, caps applied.
 */
export function applyIntentGate(data: IntentExtraction, ctx: IntentGateContext): Intent {
  const hasBody = (ctx.body ?? '').trim().length > 0;
  const linked = ctx.sources.filter(isLinked);
  const readLinked = linked.some(isRead);
  const failedLinked = linked.some((s) => !isRead(s));

  let basis = data.basis;
  let confidence = data.confidence;
  if (!hasBody && !readLinked) basis = 'inferred';
  if (basis === 'inferred') confidence = atMost(confidence, 'medium');
  if (failedLinked) confidence = atMost(confidence, 'medium');
  if (!hasBody && !readLinked) confidence = 'low';

  const changed = new Set(ctx.changedFiles.map(normPath));
  const unexplained = cleanList(
    data.unexplained_files.map(normPath).filter((p) => changed.has(p)),
    MAX_UNEXPLAINED_FILES,
  );

  const riskSeen = new Set<string>();
  const risk_areas: Intent['risk_areas'] = [];
  for (const r of data.risk_areas) {
    const label = r.label.trim();
    const key = `${r.kind}:${label.toLowerCase()}`;
    if (!label || riskSeen.has(key)) continue;
    riskSeen.add(key);
    risk_areas.push({ label, kind: r.kind });
    if (risk_areas.length >= MAX_RISK_AREAS) break;
  }

  const intent = data.intent.trim().replace(/\s+/g, ' ');
  return {
    intent: intent.length > MAX_INTENT_CHARS ? `${intent.slice(0, MAX_INTENT_CHARS - 1)}…` : intent,
    in_scope: cleanList(data.in_scope, MAX_SCOPE_ITEMS),
    out_of_scope: cleanList(data.out_of_scope, MAX_SCOPE_ITEMS),
    basis,
    confidence,
    risk_areas,
    unexplained_files: unexplained,
    sources: ctx.sources.map((s) => ({ ...s })),
  };
}

// The cache key lives in its own pure file so `db/seed.ts` can use it without
// pulling in reviewer-core (and its `openai` dependency) — see input-hash.domain.ts.
export { computeIntentInputHash, type IntentHashInput } from './input-hash.domain.js';

/** One Live Log line: `Sources (N): title used · issue #12 not_found · …`. */
export function summarizeSources(sources: IntentSource[]): string {
  if (sources.length === 0) return 'Sources (0)';
  const items = sources.map((s) => {
    const ref = s.ref && s.ref !== s.kind ? ` ${s.ref}` : '';
    const size = isRead(s) && s.chars > 0 ? ` (${s.chars} chars)` : '';
    return `${s.kind}${ref} ${s.status}${size}`;
  });
  return `Sources (${sources.length}): ${items.join(' · ')}`;
}

/**
 * The review prompt's `specs` slot (D15): read issues and docs, each with a
 * `Source: <kind> <ref> (<via>)` header; `specsRead` lists their refs for the trace.
 */
export function specsForReview(sources: ResolvedSource[]): { specs: string[]; specsRead: string[] } {
  const specs: string[] = [];
  const specsRead: string[] = [];
  for (const s of sources) {
    if (!isLinked(s) || !isRead(s) || s.text === null || s.text.trim() === '') continue;
    specs.push(`Source: ${s.kind} ${s.ref}${s.via ? ` (${s.via})` : ''}\n${s.text}`);
    specsRead.push(s.ref);
  }
  return { specs, specsRead };
}
