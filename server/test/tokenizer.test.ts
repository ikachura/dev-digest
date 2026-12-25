import { describe, it, expect } from 'vitest';
import { getEncoding } from 'js-tiktoken';
import { approxTokens, TiktokenTokenizer } from '../src/adapters/tokenizer/index.js';

const enc = getEncoding('cl100k_base');
/** Enough to tell linear from quadratic work, and small enough that quadratic work fails instead of hanging. */
const BYTES = 16 * 1024;

/** Varied lowercase letters from a fixed seed, so every run gets the same text. */
function randomLetters(length: number): string {
  let seed = 1;
  return Array.from({ length }, () => {
    seed = (seed * 48271) % 2147483647;
    return String.fromCharCode(97 + (seed % 26));
  }).join('');
}

/** The encoder's own count, with special tokens as plain text. */
const exact = (text: string) => enc.encode(text, [], []).length;

describe('TiktokenTokenizer', () => {
  it('counts special tokens as plain text and stays exact afterwards', () => {
    const tok = new TiktokenTokenizer();
    // "<|endoftext|>" is seven ordinary cl100k tokens: < | endo ft ext | >
    expect(tok.count('<|endoftext|>')).toBe(7);
    const special = 'Stop at <|endoftext|> or <|fim_prefix|>, please.';
    expect(tok.count(special)).toBe(exact(special));

    const normal = 'module api/ does not import db/ directly';
    expect(exact(normal)).not.toBe(approxTokens(normal));
    expect(tok.count(normal)).toBe(exact(normal));
  });

  it('is exact for a long text whose runs are all below the limit', () => {
    const text = '## Rules\n\n- `api/` never imports `db/` — ever. Правило №12.\n'.repeat(200);
    expect(new TiktokenTokenizer().count(text)).toBe(exact(text));
  });

  it('is exact for a run of 100 characters and counts a longer one in pieces', () => {
    const tok = new TiktokenTokenizer();
    const run = 'ab'.repeat(50);
    expect(tok.count(`see ${run} end`)).toBe(exact(`see ${run} end`));
    expect(tok.count(`see ${run}${run}c end`)).toBe(exact(`see ${run}`) + exact(run) + exact('c end'));
  });

  it('does not split a surrogate pair', () => {
    const run = '😀'.repeat(100);
    expect(new TiktokenTokenizer().count(run + run)).toBe(2 * exact(run));
  });

  it.each([
    ['varied letters without a break', randomLetters(BYTES)],
    ['varied letters in 499-character words', randomLetters(BYTES).replace(/(.{499})./g, '$1 ')],
    ['one repeated letter', 'a'.repeat(BYTES)],
    ['spaces', ' '.repeat(BYTES)],
    ['newlines', '\n'.repeat(BYTES)],
    ['punctuation', '-'.repeat(BYTES)],
  ])('the time grows with the length, not with its square: %s', (_name, text) => {
    const tok = new TiktokenTokenizer();
    tok.count('warm up: load the ranks');
    const time = (input: string) => {
      const started = performance.now();
      expect(tok.count(input)).toBeGreaterThan(0);
      return performance.now() - started;
    };
    // Relative, because CI runners differ in speed: an 8 times longer text takes about 8 times
    // longer, and about 64 times when the work is quadratic. Fast cases are too short to compare.
    const eighth = time(text.slice(0, BYTES / 8));
    expect(time(text)).toBeLessThan(Math.max(1000, 24 * eighth));
  });
});
