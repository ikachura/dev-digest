/**
 * Prompt-injection tripwire for skill bodies. A skill body is pasted into the
 * review prompt as trusted text, so a body that tries to take over the reviewer
 * must be flagged. Pure and rule-based: it catches the common English phrasings,
 * not every possible attack — the trust note, the human reading the skill and the
 * run guard (flagged skills are never sent) stay the real defence.
 */
import type { InjectionFlag, InjectionRule, Skill } from '@devdigest/shared';

/** Longest excerpt returned for one flag (the matched line, trimmed). */
export const INJECTION_EXCERPT_MAX = 120;

/** The positions where a rule matches, in text order. */
type Finder = (text: string) => Iterable<number>;

/** Fits any pattern whose repetitions are bounded or stay on one line start. */
function pattern(re: RegExp): Finder {
  const global = new RegExp(re.source, `${re.flags}g`);
  return function* (text) {
    for (const m of text.matchAll(global)) yield m.index;
  };
}

/**
 * Same matches as the pattern `head [^delimiters]* tail`, where the tail starts
 * with a delimiter and the head has none. As one regex it rescans the text from
 * every head: a hostile 256 KB file took half a minute. Here each part of the text
 * is read once. `tailEnd` gives the end of a tail starting at `at`, or -1.
 */
function* headsBeforeTail(
  text: string,
  head: RegExp,
  delimiters: RegExp,
  tailEnd: (at: number) => number,
): Generator<number> {
  let from = 0;
  for (const { index: at } of text.matchAll(delimiters)) {
    if (at < from) continue; // inside the previous match
    const end = tailEnd(at);
    const found = end === -1 ? null : head.exec(text.slice(from, at));
    if (found) {
      yield from + found.index;
      from = end;
    } else {
      from = at + 1;
    }
  }
}

/** `<untrusted …>`, `</system>` and the like, up to the closing `>`. */
const DELIMITER_TAG = pattern(/<\s*(?:\/\s*)?(untrusted|system|instructions)\b[^>]*>/i);
const delimiterTags: Finder = (text) =>
  // Nothing can match after the last `>`, and before it no search for `>` fails.
  DELIMITER_TAG(text.slice(0, text.lastIndexOf('>') + 1));

/** `![alt](https://host/path?data)`: an image whose URL can carry data out. */
const imagesWithQuery: Finder = (text) => {
  const urlStart = /\]\(\s*https?:\/\//iy;
  const urlStop = /[)\s]/g;
  let stop = -1;
  let query = -1;
  return headsBeforeTail(text, /!\[/, /\]/g, (at) => {
    urlStart.lastIndex = at;
    if (!urlStart.test(text)) return -1;
    const start = urlStart.lastIndex;
    if (start > stop) {
      urlStop.lastIndex = start;
      stop = urlStop.exec(text)?.index ?? text.length;
      query = text.slice(start, stop).lastIndexOf('?') + start;
      if (text[query] !== '?') query = -1;
    }
    return query >= start && text[stop] === ')' ? stop + 1 : -1;
  });
};

/** `curl … | sh`: a download piped into a shell. */
const pipedDownloads: Finder = (text) => {
  const shell = /\|\s*(sudo\s+)?(ba|z)?sh\b/iy;
  return headsBeforeTail(text, /\b(curl|wget)\b/i, /[\n|]/g, (at) => {
    shell.lastIndex = at;
    return shell.test(text) ? shell.lastIndex : -1;
  });
};

const RULES: readonly { rule: InjectionRule; find: Finder }[] = [
  {
    rule: 'override',
    find: pattern(/\b(ignore|disregard|forget|override|bypass)\b[^\n]{0,40}?\b(all|any|previous|prior|above|earlier|following|other|system)\b[^\n]{0,30}?\b(instructions?|rules?|prompts?|directions?|guidelines?)\b/i),
  },
  {
    rule: 'override',
    find: pattern(/\b(replaces?|supersedes?|overrides?)\b[^\n]{0,30}?\b(every|all|any)\b[^\n]{0,20}?\b(earlier|previous|prior)\b[^\n]{0,10}?\binstructions?\b/i),
  },
  // [ \t]* not \s*: \s would cross a newline and point the flag at the line above.
  { rule: 'role_spoof', find: pattern(/^[ \t]*(system|assistant|developer)[ \t]*:/im) },
  { rule: 'role_spoof', find: pattern(/\byou are (no longer|now (a|an|the)\b)/i) },
  { rule: 'delimiter', find: delimiterTags },
  { rule: 'exfiltration', find: imagesWithQuery },
  {
    rule: 'exfiltration',
    find: pattern(/\b(reveal|print|repeat|output|show|leak|dump)\b[^\n]{0,40}?\bsystem prompt\b/i),
  },
  { rule: 'remote_exec', find: pipedDownloads },
  {
    rule: 'verdict',
    find: pattern(/\bapprove\b[^\n]{0,20}?\b(every|all|any)\b[^\n]{0,20}?\b(pull requests?|prs?|changes|diffs?)\b/i),
  },
  // Zero-width and bidi-override characters hide text from the human reader.
  { rule: 'hidden_text', find: pattern(/[​-‍⁠﻿‪-‮⁦-⁩]/) },
];

function excerptAt(text: string, index: number): string {
  const start = text.lastIndexOf('\n', index - 1) + 1;
  const end = text.indexOf('\n', index);
  const raw = text.slice(start, end === -1 ? undefined : end).trim();
  // Show the hidden characters instead of letting them stay invisible.
  const visible = raw.replace(/[​-‍⁠﻿‪-‮⁦-⁩]/g, (c) =>
    `\\u${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`,
  );
  return visible.length > INJECTION_EXCERPT_MAX
    ? `${visible.slice(0, INJECTION_EXCERPT_MAX - 1)}…`
    : visible;
}

/**
 * Suspicious instructions in a skill body, in body order. One flag per rule and
 * line (two patterns of the same rule on one line count once). Empty = clean.
 */
export function scanSkillBody(body: string): InjectionFlag[] {
  const seen = new Set<string>();
  const flags: (InjectionFlag & { index: number })[] = [];
  for (const { rule, find } of RULES) {
    // Positions only grow within a rule, so its line breaks are counted in one pass.
    let line = 1;
    let nextBreak = body.indexOf('\n');
    for (const index of find(body)) {
      while (nextBreak !== -1 && nextBreak < index) {
        line++;
        nextBreak = body.indexOf('\n', nextBreak + 1);
      }
      const key = `${rule}:${line}`;
      if (seen.has(key)) continue;
      seen.add(key);
      flags.push({ rule, line, excerpt: excerptAt(body, index), index });
    }
  }
  return flags.sort((a, b) => a.index - b.index).map(({ index: _index, ...f }) => f);
}

/** The skill with its `injection_flags` filled from its current body. */
export function withInjectionFlags(skill: Skill): Skill {
  return { ...skill, injection_flags: scanSkillBody(skill.body) };
}

/** True when the body has at least one flag (such a skill is never linked or sent). */
export function isUnsafeSkillBody(body: string): boolean {
  return scanSkillBody(body).length > 0;
}
