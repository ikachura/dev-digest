/**
 * Files and lines in the model's texts (AC-19). Only the exact path of a known file,
 * alone or as `path:line` with a known line of a PR file, stays. Anything else that
 * looks like a file path or a line number is replaced as a whole.
 *
 * The text comes from the model, so every search here is linear in its length.
 */
import { UNVERIFIED_REFERENCE } from './constants.js';
import type { AllowedFile, AllowedFiles } from './known-lines.domain.js';

/** `.ts`, `.7z`; a number such as `.5` is not an extension. */
const EXTENSION = String.raw`\.(?=\p{Nd}*\p{L})[\p{L}\p{N}]+`;
const DASH = String.raw`[-\u2010-\u2015\u2212~]`;
/** More numbers right after the first one: `:3-9`, `:3:14`, `#L3-L9`, `:3,9`. */
const MORE_NUMBERS = String.raw`(?:(?:${DASH}|[:.,+&/])[Ll]?\p{Nd}+)*`;
/** A line written after a file: `:12`, `#L12`, `(12,3)`, also behind a closing quote. */
const LINE_SUFFIX = String.raw`(?:[:\uff1a#][Ll]?\p{Nd}+(?:[Cc]\p{Nd}+)?${MORE_NUMBERS}|\(\p{Nd}+(?:,\s?\p{Nd}+)?\))`;
const CLOSERS = '[`"\'*\\])\u2019\u201d]{0,4}';

/** Has a `/` and, somewhere after it, a file name with an extension. */
const PATH_IN_WORD = new RegExp(String.raw`/[^/]*${EXTENSION}(?!/?[\p{L}\p{N}])`, 'u');
const SUFFIX_HERE = new RegExp(`(${CLOSERS})(${LINE_SUFFIX})`, 'uy');

const NAME_CHAR = String.raw`[\p{L}\p{N}_@$~+.\-]`;
const LOOSE_LINES = [
  // config.ts:12
  new RegExp(String.raw`(?<!${NAME_CHAR})${NAME_CHAR}*${EXTENSION}${CLOSERS}${LINE_SUFFIX}`, 'gu'),
  // line 12, lines 3-9, lines 3 and 9
  new RegExp(
    String.raw`(?<![\p{L}\p{N}_])lines[\s:#*\x60"'(~]+\p{Nd}+(?:(?:\s*(?:${DASH}|[,&]|to|and|through)\s*)\p{Nd}+)*`,
    'giu',
  ),
  new RegExp(
    String.raw`(?<![\p{L}\p{N}_])line[\s:#*\x60"'(~]+\p{Nd}+(?:\s*${DASH}\s*\p{Nd}+|[:.,]\p{Nd}+)*`,
    'giu',
  ),
  // L12, #L12, L3-L9
  new RegExp(
    String.raw`(?:#[Ll]|(?<![\p{L}\p{N}_])L)\p{Nd}+(?:[Cc]\p{Nd}+)?(?:\s*${DASH}\s*L?\p{Nd}+)?(?![\p{L}\p{N}])`,
    'gu',
  ),
];

export function checkReferences(text: string, allowed: AllowedFiles): string {
  const out: string[] = [];
  let done = 0;
  for (const { path, file, start } of findPaths(text, allowed)) {
    if (start < done || !opensHere(text, done, start)) continue;
    const reference = readReference(text, start, path, file);
    if (!reference) continue;
    out.push(replaceUnknown(text.slice(done, start)), reference.text);
    done = reference.end;
  }
  out.push(replaceUnknown(text.slice(done)));
  return out.join('');
}

interface FoundPath {
  path: string;
  file: AllowedFile;
  start: number;
}

/** Every place where an allowed path is written, longer paths first at the same place. */
function findPaths(text: string, allowed: AllowedFiles): FoundPath[] {
  const found: FoundPath[] = [];
  for (const [path, file] of allowed) {
    for (let at = text.indexOf(path); at >= 0; at = text.indexOf(path, at + path.length)) {
      found.push({ path, file, start: at });
    }
  }
  return found.sort((a, b) => a.start - b.start || b.path.length - a.path.length);
}

/**
 * Whether a path can start at `start`: only punctuation stands between it and the last
 * space (or the reference before it), or a word closed with a dash, `:` or `=`.
 */
function opensHere(text: string, from: number, start: number): boolean {
  const last = text[start - 1];
  if (start === from || /\s/.test(last!)) return true;
  const afterWord = /[\u2014\u2013\u2026:=]/.test(last!);
  if (!afterWord && /[._\-@~$%+#]/.test(last!)) return false;
  // Stops at the first sign against it, so a long word is not read again for each path.
  for (let at = start - 1; at >= from && !/\s/.test(text[at]!); at--) {
    if (/[/\\]/.test(text[at]!) || (!afterWord && /[\p{L}\p{N}]/u.test(text[at]!))) return false;
  }
  return true;
}

/** The reference that starts with `path`, or null when it is a part of something longer. */
function readReference(
  text: string,
  start: number,
  path: string,
  file: AllowedFile,
): { text: string; end: number } | null {
  const pathEnd = start + path.length;
  SUFFIX_HERE.lastIndex = pathEnd;
  const suffix = SUFFIX_HERE.exec(text);
  // A bare name such as `line` or `42` is no reference; keeping it could hide "line 42".
  if (!suffix && !/[/.]/.test(path)) return null;
  const end = pathEnd + (suffix?.[0].length ?? 0);
  if (!closesHere(text, end)) return null;
  if (!suffix) return { text: path, end };
  const [whole, closers, line] = suffix;
  const known = file.source === 'pr' && file.lines.some((n) => line === `:${n}`);
  return { text: known && !closers ? path + whole : UNVERIFIED_REFERENCE + closers, end };
}

/** Whether a reference can end at `end`, so that it is not the start of a longer name. */
function closesHere(text: string, end: number): boolean {
  let stop = end;
  while (stop < text.length && !/\s/.test(text[stop]!)) stop++;
  const rest = text.slice(end, stop).replace(/^\.+/, '');
  if (rest === '') return true;
  // Dots go on into a name: `a.ts.bak`.
  if (text[end] === '.' && /^[\p{L}\p{N}_\-/\\]/u.test(rest)) return false;
  if (/^(?:[,;:|=<>"'`\u2018-\u201d\u2013\u2014\u2026\u2192]|-+>)/.test(rest)) return true;
  if (/^[\p{L}\p{N}_\-/\\@~$%+#]/u.test(rest)) return false;
  // Brackets and other signs close a reference, but they can also stand inside of a name.
  return !new RegExp(EXTENSION, 'u').test(rest);
}

/** Replaces the references in a text that holds no allowed one. */
function replaceUnknown(text: string): string {
  let result = text.replace(/\S+/g, (word) => {
    if (!PATH_IN_WORD.test(word)) return word;
    let from = 0;
    let to = word.length;
    while (from < to && '`"\'*([{<\u2018\u201c'.includes(word[from]!)) from++;
    while (to > from && '`"\'*)]}>,.;:!?\u2019\u201d\u2026'.includes(word[to - 1]!)) to--;
    return word.slice(0, from) + UNVERIFIED_REFERENCE + word.slice(to);
  });
  for (const pattern of LOOSE_LINES) result = result.replace(pattern, UNVERIFIED_REFERENCE);
  return result;
}
