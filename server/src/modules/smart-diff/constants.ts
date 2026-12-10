/**
 * Smart Diff roles: display order + classification rules (specs/hw03-smart-diff.md D7, D8).
 * L08 reuses ROLE_RULES as a prompt filter, so keep this file free of HTTP/DB concerns.
 *
 * Two separate orders on purpose:
 * - ROLE_ORDER — how groups are shown (core first, boilerplate last);
 * - ROLE_RULES — classification precedence: boilerplate → tests → wiring → docs,
 *   first match wins, no match → DEFAULT_ROLE ('core').
 *
 * Glob semantics (hand-written in classify.domain.ts, no dependency):
 * - the path is normalised first: `\` → `/`, a leading `./` or `/` is removed;
 * - a pattern WITHOUT `/` matches the basename, i.e. at any depth (`*.lock`, `index.ts`);
 * - a pattern WITH `/` matches the whole path, anchored at the repo root (`docs/**`);
 * - `**` + `/` = zero or more leading directories; a trailing `/**` = everything below;
 *   `*` = any run of characters except `/`; everything else is literal; case-sensitive.
 * - `dist/` and `build/` match at any depth, so `src/build/x.ts` is boilerplate too (accepted).
 */
import type { SmartDiffRole } from '@devdigest/shared';

export const ROLE_ORDER = ['core', 'tests', 'wiring', 'docs', 'boilerplate'] as const satisfies readonly SmartDiffRole[];

export const DEFAULT_ROLE: SmartDiffRole = 'core';

export interface RoleRule {
  role: Exclude<SmartDiffRole, 'core'>;
  patterns: readonly string[];
}

export const ROLE_RULES: ReadonlyArray<RoleRule> = [
  {
    role: 'boilerplate',
    patterns: [
      '*.lock',
      'pnpm-lock.yaml',
      'package-lock.json',
      'yarn.lock',
      '**/dist/**',
      '**/build/**',
      '**/__snapshots__/**',
      '*.snap',
      '*.generated.*',
      '*.min.js',
    ],
  },
  {
    role: 'tests',
    patterns: [
      '*.test.ts',
      '*.test.tsx',
      '*.it.test.ts',
      '*.spec.ts',
      '*.spec.tsx',
      '**/test/**',
      '**/tests/**',
      '**/__tests__/**',
      'e2e/**',
    ],
  },
  {
    role: 'wiring',
    patterns: [
      'index.ts',
      'index.js',
      '*.config.*',
      'tsconfig*.json',
      '.eslintrc*',
      '.env*',
      'docker-compose*.yml',
      'docker-compose*.yaml',
      '.github/**',
      '.claude/**',
    ],
  },
  {
    role: 'docs',
    patterns: ['*.md', 'docs/**', 'README*', 'CHANGELOG*', 'LICENSE*'],
  },
];
