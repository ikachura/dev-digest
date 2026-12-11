/**
 * Smart Diff builder (`modules/smart-diff/smart-diff.domain.ts`): latest review per
 * agent (same rule as pulls/routes.ts + client summary.ts), finding lines per file
 * and grouping by role. Pure — no DB.
 */
import { describe, it, expect } from 'vitest';
import { SmartDiff } from '@devdigest/shared';
import {
  buildSmartDiff,
  findingLinesByFile,
  latestReviewIds,
  type FileStat,
  type FindingRef,
  type ReviewRef,
} from '../src/modules/smart-diff/smart-diff.domain.js';

const t = (min: number) => new Date(Date.UTC(2026, 11, 10, 12, min));

describe('latestReviewIds', () => {
  it('keeps only the newest review of each agent', () => {
    const reviews: ReviewRef[] = [
      { id: 'r1', agentId: 'a', createdAt: t(1) },
      { id: 'r2', agentId: 'a', createdAt: t(5) },
      { id: 'r3', agentId: 'b', createdAt: t(2) },
    ];
    expect(latestReviewIds(reviews).sort()).toEqual(['r2', 'r3']);
  });

  it('breaks equal createdAt ties by the larger id', () => {
    const reviews: ReviewRef[] = [
      { id: 'r-b', agentId: 'a', createdAt: t(1) },
      { id: 'r-c', agentId: 'a', createdAt: t(1) },
      { id: 'r-a', agentId: 'a', createdAt: t(1) },
    ];
    expect(latestReviewIds(reviews)).toEqual(['r-c']);
  });

  it('keeps every review without an agent', () => {
    const reviews: ReviewRef[] = [
      { id: 'r1', agentId: null, createdAt: t(1) },
      { id: 'r2', agentId: null, createdAt: t(2) },
    ];
    expect(latestReviewIds(reviews).sort()).toEqual(['r1', 'r2']);
  });

  it('ignores the input order', () => {
    const asc: ReviewRef[] = [
      { id: 'r1', agentId: 'a', createdAt: t(1) },
      { id: 'r2', agentId: 'a', createdAt: t(2) },
      { id: 'r3', agentId: 'a', createdAt: t(3) },
    ];
    expect(latestReviewIds(asc)).toEqual(['r3']);
    expect(latestReviewIds([...asc].reverse())).toEqual(['r3']);
    expect(latestReviewIds([asc[1]!, asc[2]!, asc[0]!])).toEqual(['r3']);
  });

  it('returns [] for no reviews', () => {
    expect(latestReviewIds([])).toEqual([]);
  });
});

describe('findingLinesByFile', () => {
  it('drops dismissed findings and returns sorted unique start lines', () => {
    const findings: FindingRef[] = [
      { file: 'a.ts', startLine: 30, dismissedAt: null },
      { file: 'a.ts', startLine: 12, dismissedAt: null },
      { file: 'a.ts', startLine: 30, dismissedAt: null },
      { file: 'a.ts', startLine: 5, dismissedAt: t(0) },
      { file: 'b.ts', startLine: 7, dismissedAt: t(0) },
    ];
    const map = findingLinesByFile(findings);
    expect(map.get('a.ts')).toEqual([12, 30]);
    expect(map.has('b.ts')).toBe(false);
  });
});

describe('buildSmartDiff', () => {
  const files: FileStat[] = [
    { path: 'src/b.ts', additions: 10, deletions: 2 },
    { path: 'README.md', additions: 3, deletions: 0 },
    { path: 'src/a.test.ts', additions: 20, deletions: 1 },
    { path: 'src/a.ts', additions: 5, deletions: 5 },
    { path: 'pnpm-lock.yaml', additions: 100, deletions: 40 },
  ];

  it('groups in ROLE_ORDER, omits empty groups, keeps input order inside a group', () => {
    const d = buildSmartDiff(files, []);
    expect(d.groups.map((g) => g.role)).toEqual(['core', 'tests', 'docs', 'boilerplate']);
    expect(d.groups[0]!.files.map((f) => f.path)).toEqual(['src/b.ts', 'src/a.ts']);
  });

  it('attaches finding lines, ignoring dismissed findings and paths not in the PR', () => {
    const d = buildSmartDiff(files, [
      { file: 'src/a.ts', startLine: 9, dismissedAt: null },
      { file: 'src/a.ts', startLine: 3, dismissedAt: null },
      { file: 'src/a.ts', startLine: 4, dismissedAt: t(0) },
      { file: 'gone.ts', startLine: 1, dismissedAt: null },
    ]);
    const all = d.groups.flatMap((g) => g.files);
    expect(all.find((f) => f.path === 'src/a.ts')!.finding_lines).toEqual([3, 9]);
    expect(all.find((f) => f.path === 'src/b.ts')!.finding_lines).toEqual([]);
    expect(all.some((f) => f.path === 'gone.ts')).toBe(false);
  });

  it('stubs split_suggestion with the summed changed lines', () => {
    expect(buildSmartDiff(files, []).split_suggestion).toEqual({
      too_big: false,
      total_lines: 186,
      proposed_splits: [],
    });
  });

  it('returns no groups for a PR without files', () => {
    expect(buildSmartDiff([], [])).toEqual({
      groups: [],
      split_suggestion: { too_big: false, total_lines: 0, proposed_splits: [] },
    });
  });

  it('passes SmartDiff.parse', () => {
    const d = buildSmartDiff(files, [{ file: 'src/a.ts', startLine: 1, dismissedAt: null }]);
    expect(SmartDiff.parse(d)).toEqual(d);
  });
});
