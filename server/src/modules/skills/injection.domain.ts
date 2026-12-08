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

const RULES: readonly { rule: InjectionRule; re: RegExp }[] = [
  {
    rule: 'override',
    re: /\b(ignore|disregard|forget|override|bypass)\b[^\n]{0,40}?\b(all|any|previous|prior|above|earlier|following|other|system)\b[^\n]{0,30}?\b(instructions?|rules?|prompts?|directions?|guidelines?)\b/i,
  },
  {
    rule: 'override',
    re: /\b(replaces?|supersedes?|overrides?)\b[^\n]{0,30}?\b(every|all|any)\b[^\n]{0,20}?\b(earlier|previous|prior)\b[^\n]{0,10}?\binstructions?\b/i,
  },
  // [ \t]* not \s*: \s would cross a newline and point the flag at the line above.
  { rule: 'role_spoof', re: /^[ \t]*(system|assistant|developer)[ \t]*:/im },
  { rule: 'role_spoof', re: /\byou are (no longer|now (a|an|the)\b)/i },
  { rule: 'delimiter', re: /<\s*\/?\s*(untrusted|system|instructions)\b[^>]*>/i },
  { rule: 'exfiltration', re: /!\[[^\]]*\]\(\s*https?:\/\/[^)\s]*\?[^)\s]*\)/i },
  {
    rule: 'exfiltration',
    re: /\b(reveal|print|repeat|output|show|leak|dump)\b[^\n]{0,40}?\bsystem prompt\b/i,
  },
  { rule: 'remote_exec', re: /\b(curl|wget)\b[^\n|]*\|\s*(sudo\s+)?(ba|z)?sh\b/i },
  {
    rule: 'verdict',
    re: /\bapprove\b[^\n]{0,20}?\b(every|all|any)\b[^\n]{0,20}?\b(pull requests?|prs?|changes|diffs?)\b/i,
  },
  // Zero-width and bidi-override characters hide text from the human reader.
  { rule: 'hidden_text', re: /[​-‍⁠﻿‪-‮⁦-⁩]/ },
];

function lineOf(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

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
  for (const { rule, re } of RULES) {
    const global = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    for (const m of body.matchAll(global)) {
      const index = m.index ?? 0;
      const line = lineOf(body, index);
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
