import { describe, it, expect } from 'vitest';
import {
  SEED_PR_FILES,
  SEED_FINDINGS,
  SEED_PR_ADDITIONS,
  SEED_PR_DELETIONS,
} from '../src/db/seed-demo-pr.js';

interface Parsed {
  hunks: Array<{ oldStart: number; oldCount: number; newStart: number; newCount: number }>;
  adds: number;
  dels: number;
  /** new-side line number → 'add' | 'ctx' */
  newSide: Map<number, 'add' | 'ctx'>;
  /** counted from the body, per hunk */
  bodyCounts: Array<{ old: number; new: number }>;
}

function parse(patch: string): Parsed {
  const out: Parsed = { hunks: [], adds: 0, dels: 0, newSide: new Map(), bodyCounts: [] };
  let newLine = 0;
  for (const line of patch.split('\n')) {
    const h = /^@@ -(\d+),(\d+) \+(\d+),(\d+) @@/.exec(line);
    if (h) {
      out.hunks.push({
        oldStart: +h[1]!,
        oldCount: +h[2]!,
        newStart: +h[3]!,
        newCount: +h[4]!,
      });
      out.bodyCounts.push({ old: 0, new: 0 });
      newLine = +h[3]!;
      continue;
    }
    const c = out.bodyCounts[out.bodyCounts.length - 1]!;
    if (line.startsWith('+')) {
      out.adds++;
      c.new++;
      out.newSide.set(newLine++, 'add');
    } else if (line.startsWith('-')) {
      out.dels++;
      c.old++;
    } else if (line.startsWith(' ')) {
      c.old++;
      c.new++;
      out.newSide.set(newLine++, 'ctx');
    } else {
      throw new Error(`unexpected patch line: ${JSON.stringify(line)}`);
    }
  }
  return out;
}

const byPath = (p: string) => SEED_PR_FILES.find((f) => f.path === p)!;

describe('seed demo PR #482', () => {
  it('has 9 unique paths', () => {
    expect(SEED_PR_FILES).toHaveLength(9);
    expect(new Set(SEED_PR_FILES.map((f) => f.path)).size).toBe(9);
  });

  it.each(SEED_PR_FILES.map((f) => [f.path, f] as const))(
    '%s: hunk counts and +/- lines match',
    (_path, f) => {
      const p = parse(f.patch);
      expect(p.hunks.length).toBeGreaterThan(0);
      p.hunks.forEach((h, i) => {
        expect(p.bodyCounts[i]).toEqual({ old: h.oldCount, new: h.newCount });
      });
      expect(p.adds).toBe(f.additions);
      expect(p.dels).toBe(f.deletions);
    },
  );

  it('totals are +166 / -8', () => {
    expect(SEED_PR_ADDITIONS).toBe(166);
    expect(SEED_PR_DELETIONS).toBe(8);
  });

  it('anchors the findings on the new side of the patch', () => {
    const cfg = parse(byPath('src/config.ts').patch).newSide;
    expect(cfg.get(12)).toBe('add');
    expect(byPath('src/config.ts').patch).toContain("+  stripeSecretKey: 'sk_live_DEMO_ONLY_not_a_real_key',");

    const users = parse(byPath('src/api/users.ts').patch).newSide;
    for (let l = 45; l <= 52; l++) expect(['add', 'ctx']).toContain(users.get(l));

    const rl = parse(byPath('src/middleware/ratelimit.ts').patch).newSide;
    expect(rl.has(18)).toBe(true);

    const wh = parse(byPath('src/api/public/webhooks.ts').patch).newSide;
    expect(wh.has(88)).toBe(false);
  });

  it('has 4 findings, each on a seeded file; webhooks one is outside the patch', () => {
    expect(SEED_FINDINGS).toHaveLength(4);
    const paths = new Set(SEED_PR_FILES.map((f) => f.path));
    for (const f of SEED_FINDINGS) expect(paths.has(f.file)).toBe(true);
    expect(new Set(SEED_FINDINGS.map((f) => f.title)).size).toBe(4);
  });

  it('contains no real-looking Stripe key', () => {
    for (const f of SEED_PR_FILES) expect(f.patch).not.toMatch(/sk_live_[0-9a-zA-Z]{24,}/);
    for (const f of SEED_FINDINGS) {
      expect(f.rationale).not.toMatch(/sk_live_[0-9a-zA-Z]{24,}/);
    }
  });
});
