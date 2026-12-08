import type { InjectionFlag, InjectionRule } from "@devdigest/shared";

/** Flags grouped by line (in line order), so a line hit by several rules shows once. */
export function byLine(flags: InjectionFlag[]): { line: number; rules: InjectionRule[]; excerpt: string }[] {
  const groups = new Map<number, { line: number; rules: InjectionRule[]; excerpt: string }>();
  for (const f of flags) {
    const g = groups.get(f.line) ?? { line: f.line, rules: [], excerpt: f.excerpt };
    if (!g.rules.includes(f.rule)) g.rules.push(f.rule);
    groups.set(f.line, g);
  }
  return [...groups.values()].sort((a, b) => a.line - b.line);
}

/** Rule hits as the alert numbers them (a rule counts once per line). */
export function countHits(flags: InjectionFlag[]): number {
  return byLine(flags).reduce((n, g) => n + g.rules.length, 0);
}
