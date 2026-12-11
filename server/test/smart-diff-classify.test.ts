/**
 * Smart Diff path classifier (`modules/smart-diff/classify.domain.ts`) — the table
 * pins the hand-written glob semantics (D7) and the rule precedence
 * boilerplate → tests → wiring → docs → core (D8). L08 reuses the same rules as a
 * prompt filter, so a changed row here is a behaviour change, not a test fix.
 */
import { describe, it, expect } from 'vitest';
import type { SmartDiffRole } from '@devdigest/shared';
import { classifyFile, matchesGlob, normalizePath } from '../src/modules/smart-diff/classify.domain.js';
import { DEFAULT_ROLE, ROLE_ORDER } from '../src/modules/smart-diff/constants.js';

const CASES: ReadonlyArray<[path: string, role: SmartDiffRole]> = [
  // boilerplate — wins over every other rule
  ['__tests__/__snapshots__/x.snap', 'boilerplate'],
  ['pnpm-lock.yaml', 'boilerplate'],
  ['package-lock.json', 'boilerplate'],
  ['yarn.lock', 'boilerplate'],
  ['Cargo.lock', 'boilerplate'],
  ['dist/index.js', 'boilerplate'], // beats wiring's index.js
  ['client/dist/app.js', 'boilerplate'], // dist/ at any depth
  ['src/build/x.ts', 'boilerplate'], // accepted side effect of build/ at any depth (R3)
  ['src/__snapshots__/a.test.ts.snap', 'boilerplate'],
  ['src/api.generated.ts', 'boilerplate'],
  ['public/vendor.min.js', 'boilerplate'],
  // tests
  ['src/a.test.ts', 'tests'],
  ['src/a.test.tsx', 'tests'],
  ['src/a.it.test.ts', 'tests'],
  ['src/a.spec.ts', 'tests'],
  ['server/test/helpers/pg.ts', 'tests'],
  ['tests/x.ts', 'tests'],
  ['src/__tests__/util.ts', 'tests'],
  ['e2e/specs/05.flow.json', 'tests'],
  ['e2e/README.md', 'tests'], // tests beat docs
  // wiring
  ['server/src/modules/index.ts', 'wiring'],
  ['src/index.js', 'wiring'],
  ['client/next.config.mjs', 'wiring'],
  ['server/drizzle.config.ts', 'wiring'],
  ['tsconfig.json', 'wiring'],
  ['server/tsconfig.build.json', 'wiring'],
  ['.eslintrc.cjs', 'wiring'],
  ['.env.example', 'wiring'],
  ['docker-compose.yml', 'wiring'],
  ['.github/workflows/ci.yml', 'wiring'],
  ['.claude/skills/security/SKILL.md', 'wiring'], // wiring beats docs
  // docs
  ['README.md', 'docs'],
  ['docs/agent-prompts/README.md', 'docs'],
  ['docs/diagram.png', 'docs'],
  ['CHANGELOG.md', 'docs'],
  ['LICENSE', 'docs'],
  ['specs/hw03-smart-diff.md', 'docs'],
  // core — no rule matches
  ['src/config.ts', 'core'],
  ['src/api/users.ts', 'core'],
  ['src/indexer.ts', 'core'],
  ['src/index.tsx', 'core'],
  ['test.ts', 'core'],
  ['src/test-utils.ts', 'core'],
  ['package.json', 'core'],
  ['client/e2e/x.ts', 'core'], // e2e/** is anchored at the repo root
  // normalisation
  ['./src/a.test.ts', 'tests'],
  ['src\\win\\a.test.ts', 'tests'],
];

describe('classifyFile', () => {
  it.each(CASES)('%s → %s', (path, role) => {
    expect(classifyFile(path)).toBe(role);
  });
});

describe('glob semantics (D7)', () => {
  it('normalizes backslashes and a leading ./ or /', () => {
    expect(normalizePath('./src/a.ts')).toBe('src/a.ts');
    expect(normalizePath('/src/a.ts')).toBe('src/a.ts');
    expect(normalizePath('src\\win\\a.ts')).toBe('src/win/a.ts');
  });

  it('matches a slash-less pattern against the basename only', () => {
    expect(matchesGlob('deep/nested/yarn.lock', '*.lock')).toBe(true);
    expect(matchesGlob('a/index.ts', 'index.ts')).toBe(true);
    expect(matchesGlob('a/myindex.ts', 'index.ts')).toBe(false);
  });

  it('anchors a pattern with a slash at the repo root', () => {
    expect(matchesGlob('docs/a.md', 'docs/**')).toBe(true);
    expect(matchesGlob('pkg/docs/a.md', 'docs/**')).toBe(false);
    expect(matchesGlob('docs', 'docs/**')).toBe(false);
  });

  it('**/ is zero or more leading directories; * does not cross /', () => {
    expect(matchesGlob('dist/a.js', '**/dist/**')).toBe(true);
    expect(matchesGlob('a/b/dist/c/d.js', '**/dist/**')).toBe(true);
    expect(matchesGlob('mydist/a.js', '**/dist/**')).toBe(false);
    expect(matchesGlob('a/b.ts', 'a/*.ts')).toBe(true);
    expect(matchesGlob('a/x/b.ts', 'a/*.ts')).toBe(false);
  });

  it('treats regex specials literally and is case-sensitive', () => {
    expect(matchesGlob('axmin.js', '*.min.js')).toBe(false);
    expect(matchesGlob('README.md', 'readme*')).toBe(false);
  });
});

describe('constants', () => {
  it('ROLE_ORDER is the display order', () => {
    expect(ROLE_ORDER).toEqual(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
    expect(DEFAULT_ROLE).toBe('core');
  });
});
