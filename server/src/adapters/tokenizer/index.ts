/**
 * tokenizer adapter — token counter for the repo-map budget search (T3).
 *
 * The repo-map renderer (pipeline/repo-map.ts) binary-searches the largest set
 * of symbols that fits a token budget; that loop calls `count()` ≤ ~13 times.
 *
 * Default impl: js-tiktoken `cl100k_base` (pure-JS, no natives). The encoder is
 * lazy-initialised (loading the BPE ranks is the heavy part) and an encoder
 * failure falls back to the `ceil(chars / 4)` heuristic — `count` never throws.
 *
 * The input may be any repository text (SPEC-01 project documents), so special
 * tokens are counted as plain text and very long runs are counted in pieces.
 *
 * Scope: in-process, via `container.tokenizer`. Swappable in tests via a
 * mock counter (ContainerOverrides.tokenizer).
 */
import { getEncoding, type Tiktoken } from 'js-tiktoken';

export interface Tokenizer {
  count(text: string): number;
}

/** Heuristic fallback used before/instead of a real encoder. */
export function approxTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/** Longest run (in code points) that is handed to the encoder in one piece. */
const MAX_RUN = 100;

/**
 * The runs that cl100k keeps as one BPE piece: letters, whitespace, and
 * everything else but digits (those are split into threes). Merging a piece is
 * quadratic in its length, so long runs would block the event loop. Cutting them
 * changes the count of such a run slightly (about 0.2% for random letters).
 */
const RUNS = /\p{L}+|\s+|[^\s\p{L}\p{N}]+/gu;

/** Cut `text` every MAX_RUN code points inside a longer run, and nowhere else. */
function splitLongRuns(text: string): string[] {
  if (text.length <= MAX_RUN) return [text];
  const parts: string[] = [];
  let start = 0;
  for (const match of text.matchAll(RUNS)) {
    const run = match[0];
    if (run.length <= MAX_RUN) continue;
    let at = match.index;
    let taken = 0;
    // Iterating by code point never splits a surrogate pair.
    for (const char of run) {
      if (taken === MAX_RUN) {
        parts.push(text.slice(start, at));
        start = at;
        taken = 0;
      }
      at += char.length;
      taken += 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

export class TiktokenTokenizer implements Tokenizer {
  private enc?: Tiktoken;
  private broken = false;

  count(text: string): number {
    if (this.broken) return approxTokens(text);
    try {
      this.enc ??= getEncoding('cl100k_base');
    } catch {
      // BPE load failed once — don't retry per call; stick to the heuristic.
      this.broken = true;
      return approxTokens(text);
    }
    try {
      const enc = this.enc;
      let tokens = 0;
      // A long run is often one repeated character ("-----"), so identical pieces
      // are encoded once per call.
      const counted = new Map<string, number>();
      for (const part of splitLongRuns(text)) {
        let n = counted.get(part);
        if (n === undefined) {
          // No allowed and no disallowed special tokens: `<|endoftext|>` in a
          // document is ordinary text (by default the encoder throws on it).
          n = enc.encode(part, [], []).length;
          counted.set(part, n);
        }
        tokens += n;
      }
      return tokens;
    } catch {
      // This text only: one bad input must not degrade every later count.
      return approxTokens(text);
    }
  }
}
