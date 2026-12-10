/**
 * Pure path → Smart Diff role classifier. No HTTP/DB imports, so L08 can reuse it
 * as a prompt filter. Glob semantics are documented in ./constants.ts (D7).
 */
import type { SmartDiffRole } from '@devdigest/shared';
import { DEFAULT_ROLE, ROLE_RULES, type RoleRule } from './constants.js';

/** `\` → `/`, then strip a leading `./` or `/` (repeatedly). */
export function normalizePath(path: string): string {
  let p = path.replace(/\\/g, '/');
  while (p.startsWith('./') || p.startsWith('/')) p = p.startsWith('./') ? p.slice(2) : p.slice(1);
  return p;
}

const REGEX_SPECIALS = /[.+?^${}()|[\]\\]/;

/**
 * Glob → anchored RegExp: `**` + `/` → zero or more leading dirs, trailing `/**` →
 * everything below, `*` → any run except `/`, everything else literal.
 */
export function globToRegExp(glob: string): RegExp {
  let src = '';
  let i = 0;
  while (i < glob.length) {
    if (glob.startsWith('**/', i)) {
      src += '(?:.*/)?';
      i += 3;
    } else if (glob.startsWith('/**', i) && i + 3 === glob.length) {
      src += '/.*';
      i += 3;
    } else {
      const ch = glob[i]!;
      if (ch === '*') src += '[^/]*';
      else src += REGEX_SPECIALS.test(ch) ? `\\${ch}` : ch;
      i += 1;
    }
  }
  return new RegExp(`^${src}$`);
}

interface CompiledPattern {
  basename: boolean;
  re: RegExp;
}

function compile(glob: string): CompiledPattern {
  return { basename: !glob.includes('/'), re: globToRegExp(glob) };
}

function test(normalized: string, pattern: CompiledPattern): boolean {
  const target = pattern.basename ? normalized.slice(normalized.lastIndexOf('/') + 1) : normalized;
  return pattern.re.test(target);
}

/** A pattern without `/` is matched against the basename; with `/`, against the whole path. */
export function matchesGlob(path: string, glob: string): boolean {
  return test(normalizePath(path), compile(glob));
}

/** Rules precompiled once at module load, in precedence order. */
const COMPILED_RULES: ReadonlyArray<{ role: RoleRule['role']; patterns: CompiledPattern[] }> = ROLE_RULES.map(
  (rule) => ({ role: rule.role, patterns: rule.patterns.map(compile) }),
);

/** First matching ROLE_RULES entry wins; no match → DEFAULT_ROLE ('core'). */
export function classifyFile(path: string): SmartDiffRole {
  const normalized = normalizePath(path);
  for (const rule of COMPILED_RULES) {
    if (rule.patterns.some((p) => test(normalized, p))) return rule.role;
  }
  return DEFAULT_ROLE;
}
