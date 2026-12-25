/**
 * What goes into the onboarding tour: files, tasks, commands and warnings, picked
 * by fixed rules (specs/SPEC-02-onboarding-generator.md). No I/O of its own: the
 * clone is asked through `exists`.
 */
import type {
  Onboarding,
  OnboardingFact,
  OnboardingIndexSection,
  OnboardingReason,
} from '@devdigest/shared';
import { isRealEndpoint, isTestFile } from '../blast/blast.domain.js';
import type { CommentRow, IndexState, RepoFacts, SymbolRow } from '../repo-intel/types.js';
import { matchesGlob } from '../smart-diff/classify.domain.js';
import {
  COMPOSE_FILES,
  CRITICAL_PATHS_LIMIT,
  ENV_EXAMPLE_FILE,
  FIRST_TASKS_LIMIT,
  LOCK_FILES,
  NOT_READING_PATTERNS,
  READING_PATH_LIMIT,
  TASK_COMMENT_MAX_CHARS,
  TASK_SEARCH_LIMIT,
} from './constants.js';

type Exists = (path: string) => Promise<boolean>;

export interface PickedFile {
  path: string;
  fact: OnboardingFact;
}

/** Why the index cannot be used, or null. */
export function indexProblem(
  enabled: boolean,
  state: Pick<IndexState, 'status' | 'degradedReason'>,
): OnboardingReason | null {
  if (!enabled) return 'index_off';
  if (state.status === 'full' || state.status === 'partial') return null;
  if (state.degradedReason === 'no_data') return 'index_missing';
  return state.status === 'failed' ? 'index_failed' : 'index_degraded';
}

export function isOutdated(input: {
  usable: boolean;
  indexCommit: string;
  tourCommit: string | null;
}): boolean {
  return input.usable && input.indexCommit !== '' && input.indexCommit !== input.tourCommit;
}

/** How much of the repository the index covers, with the reasons for a gap. */
export function indexSummary(input: {
  files: number;
  sourceFiles: number;
  /** Source files over the index's file limit. */
  bounded: number;
  tooLarge: number;
  partial: boolean;
}): NonNullable<Onboarding['index']> {
  const summary = { files: input.files, source_files: input.sourceFiles };
  if (!input.partial && input.files >= input.sourceFiles) return { ...summary, warning: null };
  return {
    ...summary,
    warning: [
      ...(input.bounded > 0 ? (['over_limit'] as const) : []),
      ...(input.tooLarge > 0 ? (['too_large'] as const) : []),
      ...(input.partial ? (['incomplete'] as const) : []),
    ],
  };
}

/** Sections whose index data is not there; `null` = the tour is made without an index. */
export function missingSections(
  index: Pick<RepoFacts, 'files' | 'available'> | null,
): OnboardingIndexSection[] {
  if (!index || index.files.length === 0) return ['critical_paths', 'reading_path', 'first_tasks'];
  const { facts, graph } = index.available;
  return [
    ...(facts && graph ? [] : (['critical_paths'] as const)),
    ...(graph ? [] : (['first_tasks'] as const)),
  ];
}

/** Routes and cron jobs without fixtures of tests and client calls to full URLs. */
export function entryPoints(
  facts: RepoFacts['facts'],
): Map<string, Extract<OnboardingFact, { kind: 'entry' }>> {
  const entries = new Map<string, Extract<OnboardingFact, { kind: 'entry' }>>();
  for (const { file, endpoints, crons } of facts) {
    if (isTestFile(file)) continue;
    const routes = endpoints.filter(isRealEndpoint);
    if (routes.length > 0 || crons.length > 0) entries.set(file, { kind: 'entry', routes, crons });
  }
  return entries;
}

/** Files where work enters the system, topped up with files of the import chains. */
export async function pickCriticalPaths(input: {
  files: string[];
  facts: RepoFacts['facts'];
  chains: string[][];
  exists: Exists;
}): Promise<PickedFile[]> {
  const entries = entryPoints(input.facts);
  const candidates: PickedFile[] = [
    ...input.files.flatMap((path) => {
      const fact = entries.get(path);
      return fact ? [{ path, fact }] : [];
    }),
    ...input.chains.flatMap((files) =>
      files
        .filter((path) => !isTestFile(path))
        .map((path) => ({ path, fact: { kind: 'chain' as const, files } })),
    ),
  ];

  const picked = new Map<string, PickedFile>();
  for (const candidate of candidates) {
    if (picked.size >= CRITICAL_PATHS_LIMIT) break;
    const { path, fact } = candidate;
    if (picked.has(path) || !(await input.exists(path))) continue;
    if (fact.kind !== 'chain') {
      picked.set(path, candidate);
      continue;
    }
    // The chain is shown too, so it names only files of the clone.
    const present = await Promise.all(fact.files.map(input.exists));
    picked.set(path, { path, fact: { ...fact, files: fact.files.filter((_, i) => present[i]) } });
  }
  return [...picked.values()];
}

/** The first `limit` files worth reading, in the given (rank) order. */
export async function pickReadingPath(
  files: string[],
  exists: Exists,
  limit = READING_PATH_LIMIT,
): Promise<string[]> {
  const picked: string[] = [];
  for (const path of files) {
    if (picked.length >= limit) break;
    if (isTestFile(path) || NOT_READING_PATTERNS.some((glob) => matchesGlob(path, glob))) continue;
    if (await exists(path)) picked.push(path);
  }
  return picked;
}

/** Files with a TODO or FIXME, then files with code that no test file imports. */
export function pickFirstTasks(input: {
  /** Files of the reading order; only the first 50 count. */
  candidates: string[];
  comments: CommentRow[];
  symbols: Pick<SymbolRow, 'file' | 'kind'>[];
  imports: RepoFacts['imports'];
  /** Without the import graph nobody can say that a file has no test. */
  graphAvailable: boolean;
}): PickedFile[] {
  const files = input.candidates.slice(0, TASK_SEARCH_LIMIT);

  const commented = files.flatMap((path): PickedFile[] => {
    const found = findTaskComment(input.comments.filter((c) => c.file === path));
    return found ? [{ path, fact: { kind: 'comment', ...found } }] : [];
  });

  const withCode = new Set(
    input.symbols.filter((s) => s.kind === 'function' || s.kind === 'class').map((s) => s.file),
  );
  const tested = new Set(input.imports.filter((i) => isTestFile(i.from)).map((i) => i.to));
  const taken = new Set(commented.map((task) => task.path));
  const untested = !input.graphAvailable
    ? []
    : files
        .filter((path) => withCode.has(path) && !tested.has(path) && !taken.has(path))
        .map((path): PickedFile => ({ path, fact: { kind: 'no_test' } }));

  return [...commented, ...untested].slice(0, FIRST_TASKS_LIMIT);
}

/** The first TODO or FIXME of the comments: its line and the rest of that line. */
export function findTaskComment(
  comments: { line: number; text: string }[],
): { line: number; text: string } | null {
  for (const comment of comments) {
    const at = comment.text.search(/\b(?:TODO|FIXME)\b/);
    if (at < 0) continue;
    const line = comment.text.slice(at).split('\n', 1)[0]!.slice(0, TASK_COMMENT_MAX_CHARS);
    const text = cleanText(line) // last: the cut can split an emoji
      .replace(/\*\/\s*$/, '')
      .trim();
    return { line: comment.line + comment.text.slice(0, at).split('\n').length - 1, text };
  }
  return null;
}

/**
 * How to run the project. Users paste these into a terminal, so they are fixed
 * strings: the repository only decides which of them apply.
 */
export function runCommands(input: { rootFiles: string[]; scripts: string[] }): string[] {
  const has = (name: string) => input.rootFiles.includes(name);
  const manager = has('package.json')
    ? (LOCK_FILES.find(([file]) => has(file))?.[1] ?? 'npm')
    : null;
  const script = ['dev', 'start'].find((name) => input.scripts.includes(name));
  return [
    ...(manager ? [`${manager} install`] : []),
    ...(has(ENV_EXAMPLE_FILE) ? ['cp .env.example .env'] : []),
    ...(COMPOSE_FILES.some(has) ? ['docker compose up -d'] : []),
    ...(manager && script ? [`${manager} run ${script}`] : []),
  ];
}

/** Postgres `jsonb` rejects NUL and lone surrogates. */
export function cleanText(text: string): string {
  return text.replace(/\u0000|\p{Surrogate}/gu, '');
}
