import type { ContextSkipReason } from '@devdigest/shared';
import { TRUNCATED_MARK } from './constants.js';
import type { ReviewDocument, SkillRef, TokenCounter } from './types.js';

/** Which documents go into the prompt, in what order and how much of them. Pure. */

export interface SelectedPath {
  path: string;
  /** The skill that brought the document in; null for the agent's own one. */
  via: SkillRef | null;
}

/**
 * Prompt order: the agent's own documents, then those of its skills in skill
 * order. A path that comes up again keeps its first place only.
 */
export function mergePaths(
  own: readonly string[],
  skills: readonly { skill: SkillRef; paths: readonly string[] }[],
): SelectedPath[] {
  const byPath = new Map<string, SelectedPath>();
  for (const path of own) if (!byPath.has(path)) byPath.set(path, { path, via: null });
  for (const { skill, paths } of skills)
    for (const path of paths) if (!byPath.has(path)) byPath.set(path, { path, via: skill });
  return [...byPath.values()];
}

export type LimitOutcome =
  | { outcome: 'full' }
  /** `budget` is what is left for the text and its mark. */
  | { outcome: 'cut'; budget: number }
  | { outcome: 'skipped' };

/**
 * Fit documents of these sizes (tokens) into `limit`. The first one that does not
 * fit is cut, and everything after it is skipped. It is skipped itself when there
 * is no room for the mark and at least one token of text.
 */
export function planLimit(
  sizes: readonly number[],
  limit: number,
  markTokens: number,
): LimitOutcome[] {
  let left = limit;
  let closed = false;
  return sizes.map((size) => {
    if (closed) return { outcome: 'skipped' };
    if (size <= left) {
      left -= size;
      return { outcome: 'full' };
    }
    closed = true;
    return left > markTokens ? { outcome: 'cut', budget: left } : { outcome: 'skipped' };
  });
}

/** Characters counted at once: counting a long text is slow, so never the whole of it. */
const BLOCK_CHARS = 2_000;

/** `end`, or one less when it would split a surrogate pair. */
function safeEnd(text: string, end: number): number {
  const before = text.charCodeAt(end - 1);
  const after = text.charCodeAt(end);
  const splits = before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff;
  return splits ? end - 1 : end;
}

/**
 * The start of `text` with the `[truncated]` mark, at most `budget` tokens
 * together. `budget` must have room for the mark.
 */
export function cutToBudget(
  text: string,
  budget: number,
  counter: TokenCounter,
): { text: string; tokens: number } {
  let left = budget - counter.count(TRUNCATED_MARK);
  let end = 0;
  while (end < text.length) {
    const next = safeEnd(text, Math.min(end + BLOCK_CHARS, text.length));
    const size = counter.count(text.slice(end, next));
    if (size > left) {
      // The last block: the longest start of it that still fits.
      let low = end;
      let high = next;
      while (high - low > 1) {
        const middle = (low + high) >> 1;
        if (counter.count(text.slice(end, safeEnd(text, middle))) <= left) low = middle;
        else high = middle;
      }
      end = safeEnd(text, low);
      break;
    }
    left -= size;
    end = next;
  }
  // Tokens can merge differently where blocks meet, so the result is counted as a whole.
  for (;;) {
    const cut = text.slice(0, end) + TRUNCATED_MARK;
    const tokens = counter.count(cut);
    if (tokens <= budget || end === 0) return { text: cut, tokens };
    end = safeEnd(text, Math.max(0, end - 2 * (tokens - budget)));
  }
}

const REASON_TEXT: Record<ContextSkipReason, string> = {
  not_found: 'not found',
  empty: 'empty',
  too_large: 'too large',
  unreadable: 'unreadable',
  no_clone: 'no local clone',
  over_limit: 'over the limit',
};

/** A file name may hold line breaks; one log entry must stay one line. */
function onOneLine(path: string): string {
  // eslint-disable-next-line no-control-regex
  return path.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, '_');
}

/** Run-log lines: how many documents, how large, and what was cut or skipped. No document text. */
export function describeSelection(
  attachedCount: number,
  docs: readonly ReviewDocument[],
  skipped: readonly { path: string; reason: ContextSkipReason }[],
  totalTokens: number,
): string[] {
  if (attachedCount === 0) return [];
  return [
    `Project context: ${attachedCount} attached, ${docs.length} sent, ≈ ${totalTokens} tokens`,
    ...docs
      .filter((d) => d.cut)
      .map((d) => `Project context: ${onOneLine(d.path)} cut to ≈ ${d.tokens} tokens (over the limit)`),
    ...skipped.map((s) => `Project context: ${onOneLine(s.path)} skipped (${REASON_TEXT[s.reason]})`),
  ];
}
