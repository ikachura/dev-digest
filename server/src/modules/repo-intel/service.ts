/**
 * RepoIntelService — the facade every feature reads the codebase index through.
 *
 * Reads are served from the persistent Postgres index. When it can't be used
 * (flag off, never indexed, failed run) a method degrades instead of throwing
 * (see types.ts header):
 *   - array methods return `[]`, object methods carry `degraded` + `reason`;
 *   - `getBlastRadius` falls back to a best-effort search over the clone, or to
 *     an empty result when the caller passes `indexOnly`;
 *   - `getIndexState` synthesises a degraded row.
 * `getCallerSignatures` and `getUnresolvedReferences` parse the changed files of
 * the clone on demand (diff-scoped).
 */
import type { CodeSymbol, RepoRef } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import { extractEndpoints } from '../../adapters/codeindex/extract.js';
import {
  parseComments,
  parseImports,
  parseInvocationHeads,
  parseSymbols,
  langForFile,
} from '../../adapters/astgrep/index.js';
import { readContainedFile } from '../../platform/contained-read.js';
import { stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { RepoIntelRepository, type FullSymbolRow, type RepoBasics } from './repository.js';
import type {
  BlastCallerRow,
  BlastChangedSymbol,
  BlastOptions,
  BlastResult,
  BlastSymbolStats,
  CommentRow,
  DegradedReason,
  FileRankRow,
  IndexResult,
  IndexState,
  RefRow,
  RepoFacts,
  RepoIntel,
  RepoMapResult,
  SignatureRow,
  SourceFileStats,
  SymbolRow,
} from './types.js';
import {
  BFS_DEPTH,
  DEFAULT_REPO_MAP_TOKEN_BUDGET,
  INDEX_JOB_KIND,
  INDEXER_VERSION,
  MAX_CALLERS_PER_SYMBOL,
  REFRESH_JOB_KIND,
  RESYNC_JOB_KIND,
  SUPPORTED_EXT,
} from './constants.js';
import { runFullIndex, type IndexPayload } from './pipeline/full.js';
import { runIncremental } from './pipeline/incremental.js';
import { walkClone } from './pipeline/walk.js';

/**
 * GLOBALS allowlist — common JS/TS builtins + runtime that appear as bare
 * invocations and are NOT phantoms. Tune for PRECISION (false-positive cost
 * > false-negative cost). Anything we miss here can be added
 * later; everything we include here is widely-used baseline.
 *
 * Kept module-scoped (not re-built per call) so the `.has(name)` lookup stays
 * O(1) on the hot path. The list intentionally errs on the inclusive side for
 * standard globals — better to under-flag than to spam reviewers with noise.
 */
const PHANTOM_GLOBALS_ALLOWLIST: ReadonlySet<string> = new Set([
  // Console / process / runtime
  'console', 'process', 'globalThis', 'require', 'module', 'exports',
  '__dirname', '__filename',
  // Math/JSON
  'Math', 'JSON',
  // Core ctors
  'Object', 'Array', 'String', 'Number', 'Boolean', 'Symbol', 'Promise',
  'Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError',
  'Map', 'Set', 'WeakMap', 'WeakSet', 'Date', 'RegExp', 'Proxy', 'Reflect',
  'BigInt',
  // Timers / microtask
  'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval',
  'setImmediate', 'clearImmediate', 'queueMicrotask', 'structuredClone',
  // Web/Fetch standard
  'fetch', 'URL', 'URLSearchParams', 'TextEncoder', 'TextDecoder',
  'AbortController', 'AbortSignal', 'Headers', 'Request', 'Response',
  'FormData', 'Blob', 'File', 'FileReader',
  // Node
  'Buffer',
  // Browser globals
  'window', 'document', 'navigator', 'localStorage', 'sessionStorage',
  'performance', 'crypto', 'location', 'history',
  // Numeric coercion / URI
  'parseInt', 'parseFloat', 'isNaN', 'isFinite',
  'encodeURIComponent', 'decodeURIComponent', 'encodeURI', 'decodeURI',
  // Misc keywords-that-parse-as-identifiers
  'super', 'this', 'arguments', 'undefined', 'NaN', 'Infinity',
  // Test/runtime affordances (vitest/jest globals; harmless to allow)
  'describe', 'it', 'test', 'expect', 'beforeAll', 'beforeEach',
  'afterAll', 'afterEach', 'vi', 'jest',
]);

type IndexRunKind = 'full' | 'refresh' | 'resync' | 'sync';

interface IndexRunQueue {
  /** Settles (never rejects) when the last queued run has really ended. */
  tail: Promise<unknown>;
  /** Queued runs that have not started yet, at most one per kind. */
  waiting: Map<IndexRunKind, Promise<unknown>>;
}

/**
 * Index runs per repo. Process-wide, not per instance: the HTTP plugin and
 * `container.repoIntel` hold separate services over the same rows and clone.
 */
const indexRuns = new Map<string, IndexRunQueue>();

/** What a run of each kind gives; joining a waiting run relies on it. */
type RunResult<K extends IndexRunKind> = K extends 'sync' ? { head: string } : IndexResult;

/**
 * At most one index run per repo at a time: overlapping runs delete each other's
 * rows while one of them stamps the index `full`. A sync-only run takes a place
 * too, because it moves files that an index run could be reading.
 *
 * A request QUEUES behind a started run instead of joining it: that run may have
 * read the clone before the newest commit was fetched. It does join a run of the
 * same kind that is still waiting, because that one will start later than the
 * request. The queue follows the run itself, so a job whose `withTimeout` gave up
 * keeps its place until its abandoned run ends.
 */
function runExclusive<K extends IndexRunKind>(
  repoId: string,
  kind: K,
  run: () => Promise<RunResult<K>>,
): Promise<RunResult<K>> {
  const queue = queueOf(repoId);
  const joined = queue.waiting.get(kind);
  if (joined) return joined as Promise<RunResult<K>>;

  const result = append(repoId, queue, () => {
    queue.waiting.delete(kind);
    return run();
  });
  queue.waiting.set(kind, result);
  return result;
}

function queueOf(repoId: string): IndexRunQueue {
  const queue = indexRuns.get(repoId) ?? { tail: Promise.resolve(), waiting: new Map() };
  indexRuns.set(repoId, queue);
  return queue;
}

/** Start `run` when everything queued before it has ended. */
function append<T>(repoId: string, queue: IndexRunQueue, run: () => Promise<T>): Promise<T> {
  const result = queue.tail.then(run);
  const tail = result
    .catch(() => undefined) // the caller sees the error; the next run must still start
    .then(() => {
      if (queue.tail === tail) indexRuns.delete(repoId);
    });
  queue.tail = tail;
  return result;
}

/** After this time the job runner has given up an index run (platform/jobs.ts). */
const STABLE_READ_WAIT_MS = 120_000;

/** `read` in its own place of the queue, or without one after `waitMs`. */
function readInQueue<T>(repoId: string, read: () => Promise<T>, waitMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let started = false;
    const start = () => {
      started = true;
      const reading = Promise.resolve().then(read);
      reading.then(resolve, reject);
      return reading;
    };
    const timer = setTimeout(() => void start().catch(() => undefined), waitMs);
    // A place that was given up does nothing when its turn comes.
    append(repoId, queueOf(repoId), async () => {
      if (started) return;
      clearTimeout(timer);
      await start();
    }).catch(() => undefined); // the caller already has the error
  });
}

/**
 * The text of the clone's `.git/HEAD`, or null when git would not accept the folder
 * as a repository. Git then silently uses the repository AROUND the folder, which
 * for the default clone folder is this project itself, so git must never run in such
 * a folder. The conditions are the ones git checks: HEAD holds a ref or a commit,
 * and `objects` and `refs` are folders.
 */
export async function readCloneHead(clonePath: string): Promise<string | null> {
  const head = await readContainedFile(clonePath, '.git/HEAD', { maxBytes: 4096 });
  if (!head || !/^(ref:\s*refs\/|[0-9a-f]{40})/.test(head)) return null;
  try {
    const folders = await Promise.all(
      ['objects', 'refs'].map((name) => stat(join(clonePath, '.git', name))),
    );
    return folders.every((folder) => folder.isDirectory()) ? head : null;
  } catch {
    return null;
  }
}

/**
 * The branch the clone is on. `git clone` checks out the remote's default branch
 * and nothing switches it later, while `repos.default_branch` is never filled from
 * GitHub. Null for a detached HEAD, and for a name git could read as an option or
 * a refspec: the clone is untrusted and the name becomes a git argument.
 */
function branchOf(head: string): string | null {
  return head.match(/^ref: refs\/heads\/([^\s:~^?*[\\+-][^\s:~^?*[\\]*)\s*$/)?.[1] ?? null;
}

export class RepoIntelService implements RepoIntel {
  private readonly repo: RepoIntelRepository;

  constructor(private container: Container) {
    this.repo = new RepoIntelRepository(container.db);
  }

  // -------------------------------------------------------------------------
  // Indexing — T2.2 worker. The job handlers (registered via
  // registerIndexJobHandlers below) are the ASYNC entry; these methods are
  // SYNC-from-the-handler (they ARE the handler body). HTTP/Repo callers go
  // through `container.jobs.enqueue(INDEX_JOB_KIND, ...)` so the clone job
  // closes promptly and the index runs in the background.
  // -------------------------------------------------------------------------

  /**
   * Run a full index of the repo INLINE (no enqueue). The job handler for
   * INDEX_JOB_KIND delegates to this, and tests / explicit calls can also
   * use it. The CI runner needs the synchronous variant — long-running CI
   * jobs already have their own time budget and don't want a second queue.
   */
  async indexRepo(repoId: string): Promise<IndexResult> {
    return runExclusive(repoId, 'full', () =>
      runFullIndex(this.container, this.repo, { repoId }),
    );
  }

  /**
   * Run an incremental refresh INLINE. Same enqueue/inline split as indexRepo.
   * If the persisted state is missing or its `indexerVersion` is stale, this
   * delegates to `runFullIndex` internally.
   */
  async refreshIndex(repoId: string): Promise<IndexResult> {
    return runExclusive(repoId, 'refresh', () =>
      runIncremental(this.container, this.repo, { repoId }),
    );
  }

  /**
   * Manual "re-analyze": advance the clone to its default branch at origin (so the
   * index reflects the latest code), then run an incremental refresh — or a full
   * index when the stored one is not `full`: an incremental pass over an unchanged
   * SHA only touches the row, so it could never repair a partial index. The
   * incremental pass falls back to a full reindex internally when the diff base
   * is unreachable or the indexer version moved, so this is always
   * correct — never a destructive re-clone. Degrades (never throws) when the
   * repo isn't cloned yet or the fetch fails.
   */
  async resyncRepo(repoId: string): Promise<IndexResult> {
    // The fetch is inside the exclusive section: it moves the clone's files, which
    // another run could be reading.
    return runExclusive(repoId, 'resync', () => this.syncAndIndex(repoId));
  }

  /**
   * Move the clone to the latest commit of its default branch; rejects on failure.
   * Resolves without waiting for the index run that follows a successful sync.
   *
   * That run takes the place right behind the sync, in the same call. Nothing can
   * then read a new clone next to an old index, and the index catches up even when
   * the caller has stopped waiting for a slow sync.
   */
  async syncClone(repoId: string, onIndexError?: (err: unknown) => void): Promise<{ head: string }> {
    const queue = queueOf(repoId);
    const joined = queue.waiting.has('sync'); // its index run is already queued behind it
    const synced = runExclusive(repoId, 'sync', async () => {
      const repo = await this.repo.getRepoBasics(repoId);
      const result = repo && (await this.syncToDefaultBranch(repo));
      if (!result) throw new NotFoundError('The repository has no local clone');
      return result;
    });
    if (!joined) {
      append(repoId, queue, async () => {
        const head = await synced.then((result) => result.head, () => null);
        if (head === null) return;
        // On an unchanged commit a repository that can never reach `full` would be rebuilt every time.
        const state = await this.repo.tryGetIndexState(repoId);
        if (state?.lastIndexedSha === head) await runIncremental(this.container, this.repo, { repoId });
        else await this.indexSyncedClone(repoId);
      }).catch((err: unknown) => onIndexError?.(err));
    }
    return synced;
  }

  /** Null, without calling git, when there is no usable clone; rejects when the fetch fails. */
  private async syncToDefaultBranch(repo: RepoBasics): Promise<{ head: string } | null> {
    const head = repo.clonePath ? await readCloneHead(repo.clonePath) : null;
    if (head === null) return null;
    const branch = branchOf(head) ?? repo.defaultBranch;
    return this.container.git.sync({ owner: repo.owner, name: repo.name }, branch);
  }

  private async syncAndIndex(repoId: string): Promise<IndexResult> {
    const startedAt = Date.now();
    const repo = await this.repo.getRepoBasics(repoId);
    try {
      if (!repo || !(await this.syncToDefaultBranch(repo))) {
        return { status: 'degraded', filesIndexed: 0, filesSkipped: 0, durationMs: Date.now() - startedAt, reason: 'no_clone' };
      }
    } catch (err) {
      return {
        status: 'degraded',
        filesIndexed: 0,
        filesSkipped: 0,
        durationMs: Date.now() - startedAt,
        reason: `sync_failed:${err instanceof Error ? err.message : String(err)}`,
      };
    }
    return this.indexSyncedClone(repoId);
  }

  /** Full when the stored index is not: an incremental pass can't fill what an earlier run left out. */
  private async indexSyncedClone(repoId: string): Promise<IndexResult> {
    const state = await this.repo.tryGetIndexState(repoId);
    if (state && state.status !== 'full') {
      return runFullIndex(this.container, this.repo, { repoId });
    }
    return runIncremental(this.container, this.repo, { repoId });
  }

  /**
   * Register the INDEX_JOB_KIND + REFRESH_JOB_KIND handlers on the JobRunner.
   * Mirrors `RepoService.registerCloneJobHandler` so the registration is an
   * explicit one-shot at app startup (`repoIntel/routes.ts` invokes this).
   *
   * The handlers swallow the IndexResult on purpose — JobRunner expects
   * `Promise<void>`. Status/progress is observable via `repo_index_state`.
   */
  /**
   * Tenancy guard for the HTTP routes: the indexer itself is tenant-agnostic
   * (keyed by repoId), so callers must prove the repo is in their workspace.
   */
  async assertRepoInWorkspace(workspaceId: string, repoId: string): Promise<void> {
    if (!(await this.repo.repoInWorkspace(workspaceId, repoId))) {
      throw new NotFoundError('Repo not found');
    }
  }

  registerIndexJobHandlers(): void {
    this.container.jobs.register(INDEX_JOB_KIND, async (payload) => {
      await this.indexRepo((payload as IndexPayload).repoId);
    });
    this.container.jobs.register(REFRESH_JOB_KIND, async (payload) => {
      await this.refreshIndex((payload as IndexPayload).repoId);
    });
    this.container.jobs.register(RESYNC_JOB_KIND, async (payload) => {
      await this.resyncRepo((payload as IndexPayload).repoId);
    });
  }

  /**
   * ALWAYS works. If `repo_index_state` exists and has a row, returns it.
   * Otherwise synthesises a degraded row so callers can branch on `degraded`
   * without ever hitting a thrown error.
   */
  async getIndexState(repoId: string): Promise<IndexState> {
    const persisted = await this.repo.tryGetIndexState(repoId);
    if (persisted) return persisted;
    return {
      repoId,
      status: 'degraded',
      filesIndexed: 0,
      filesSkipped: 0,
      durationMs: 0,
      reason: 'no_data',
      lastIndexedSha: '',
      indexerVersion: INDEXER_VERSION,
      updatedAt: new Date(0),
      degraded: true,
      degradedReason: 'no_data',
    };
  }

  // -------------------------------------------------------------------------
  // Reads.
  // -------------------------------------------------------------------------

  /**
   * Who depends on the symbols declared in `changedFiles`.
   *
   * A `full` or `partial` index is served straight from Postgres (a partial one
   * is tagged `degraded` / `index_partial`). Without a usable index the result is
   * always degraded, with the reason why:
   *   - `indexOnly` → empty, and the clone is never touched;
   *   - otherwise → best-effort search over `container.codeIndex`, which re-reads
   *     the clone per symbol, has no rank (0) and no known commit for its lines.
   */
  async getBlastRadius(
    repoId: string,
    changedFiles: string[],
    opts: BlastOptions = {},
  ): Promise<BlastResult> {
    const enabled = this.container.config.repoIntelEnabled;
    const state = enabled ? await this.repo.tryGetIndexState(repoId) : null;
    const usable = state?.status === 'full' || state?.status === 'partial';
    if (state && usable && changedFiles.length > 0) {
      return this.persistentBlast(repoId, changedFiles, state);
    }

    const reason: DegradedReason = enabled ? (state?.degradedReason ?? 'no_data') : 'flag_off';
    const empty: BlastResult = {
      changedSymbols: [],
      callers: [],
      impactedEndpoints: [],
      degraded: true,
      reason,
    };
    if (opts.indexOnly) return empty;

    const repo = await this.repo.getRepoBasics(repoId);
    if (!repo || !repo.clonePath || changedFiles.length === 0) return empty;

    const ref: RepoRef = { owner: repo.owner, name: repo.name };
    const changedSet = new Set(changedFiles);

    let allSymbols: CodeSymbol[];
    try {
      allSymbols = await this.container.codeIndex.symbols(ref);
    } catch {
      return empty;
    }

    // changed symbols = declared in any changed file (dedup by name+file).
    const changedSymbols: BlastChangedSymbol[] = [];
    const seen = new Set<string>();
    for (const s of allSymbols) {
      if (!changedSet.has(s.path)) continue;
      const key = `${s.name}:${s.path}`;
      if (seen.has(key)) continue;
      seen.add(key);
      changedSymbols.push({ file: s.path, name: s.name, kind: s.kind });
    }

    const callerRows: BlastCallerRow[] = [];
    const endpoints = new Set<string>();
    const callerSeen = new Set<string>();

    for (const sym of changedSymbols) {
      let refs;
      try {
        refs = await this.container.codeIndex.references(ref, sym.name);
      } catch {
        continue;
      }
      const callerFiles = new Set<string>();
      for (const r of refs) {
        if (r.fromPath === sym.file) continue; // skip the decl's own file
        const callerName = enclosingSymbolName(allSymbols, r.fromPath, r.line);
        const key = `${r.fromPath}|${callerName}|${sym.name}`;
        if (callerSeen.has(key)) continue;
        callerSeen.add(key);
        callerRows.push({
          file: r.fromPath,
          symbol: callerName,
          viaSymbol: sym.name,
          line: r.line,
          rank: 0, // ripgrep/degraded path has no persistent rank
        });
        callerFiles.add(r.fromPath);
      }

      // Detect HTTP routes reachable from any caller file (best-effort, just
      // like the legacy blast service).
      for (const file of callerFiles) {
        const content = await readClone(repo.clonePath, file);
        if (!content) continue;
        for (const e of extractEndpoints(content)) endpoints.add(e);
      }
    }

    return {
      changedSymbols,
      callers: callerRows,
      impactedEndpoints: [...endpoints],
      degraded: true,
      reason,
    };
  }

  /**
   * Persistent-index blast (T3): reads symbols / resolved references / file_rank
   * / file_facts straight from Postgres — NO clone parsing on the hot path.
   * The caller passes the `state` it already read, so status, SHA and reason come
   * from one row.
   *
   * Callers are PRECISE: only references whose `decl_file` resolved to a changed
   * file count. That favours precision over recall — an ambiguous
   * (NULL decl_file) reference is not asserted as a caller.
   */
  private async persistentBlast(
    repoId: string,
    changedFiles: string[],
    state: IndexState,
  ): Promise<BlastResult> {
    const origin: Pick<BlastResult, 'indexedSha' | 'degraded' | 'reason'> = {
      indexedSha: state.lastIndexedSha || undefined,
      ...(state.status === 'partial'
        ? { degraded: true, reason: 'index_partial' }
        : { degraded: false }),
    };

    // Changed symbols = declared in a changed file. Skip the qualified
    // `Class.method` dual-emit (the bare form already covers the name).
    const declRows = (await this.repo.getSymbolRows(repoId, changedFiles)).sort(
      (a, b) =>
        compareText(a.path, b.path) || (a.line ?? 0) - (b.line ?? 0) || compareText(a.name, b.name),
    );
    const changedSymbols: BlastChangedSymbol[] = [];
    const nameSet = new Set<string>();
    const seenSym = new Set<string>();
    for (const s of declRows) {
      if (s.name.includes('.')) continue;
      const key = `${s.name}:${s.path}`;
      if (!seenSym.has(key)) {
        seenSym.add(key);
        changedSymbols.push({ file: s.path, name: s.name, kind: s.kind });
      }
      nameSet.add(s.name);
    }
    if (nameSet.size === 0) {
      return { changedSymbols, callers: [], impactedEndpoints: [], symbolStats: [], ...origin };
    }

    // Resolved cross-file callers. The SQL has no ORDER BY: sort before the dedupe
    // below, so the line kept per caller is always the first one.
    const callerRows = (
      await this.repo.getResolvedCallers(repoId, changedFiles, [...nameSet])
    ).sort((a, b) => compareText(a.fromPath, b.fromPath) || a.line - b.line);
    const callerFiles = [...new Set(callerRows.map((c) => c.fromPath))];

    // Enclosing caller symbol from the callers' persistent symbol rows.
    const callerSymRows = await this.repo.getSymbolRows(repoId, callerFiles);
    const symsByFile = new Map<string, FullSymbolRow[]>();
    for (const s of callerSymRows) {
      const arr = symsByFile.get(s.path);
      if (arr) arr.push(s);
      else symsByFile.set(s.path, [s]);
    }

    const callers: BlastCallerRow[] = [];
    const seenCaller = new Set<string>();
    for (const c of callerRows) {
      const enclosing =
        enclosingFromRows(symsByFile.get(c.fromPath) ?? [], c.line) ??
        c.fromPath.split('/').pop() ??
        c.fromPath;
      const key = `${c.fromPath}|${enclosing}|${c.toSymbol}`;
      if (seenCaller.has(key)) continue;
      seenCaller.add(key);
      callers.push({
        file: c.fromPath,
        symbol: enclosing,
        viaSymbol: c.toSymbol,
        line: c.line,
        rank: c.rank,
      });
    }
    callers.sort(
      (a, b) => b.rank - a.rank || compareText(a.file, b.file) || a.line - b.line,
    );

    // Cap per changed symbol; the stats keep the honest total and every file.
    const statsBySymbol = new Map<string, { callersTotal: number; files: Set<string> }>();
    const cappedCallers: BlastCallerRow[] = [];
    for (const c of callers) {
      let stats = statsBySymbol.get(c.viaSymbol);
      if (!stats) {
        stats = { callersTotal: 0, files: new Set() };
        statsBySymbol.set(c.viaSymbol, stats);
      }
      stats.callersTotal += 1;
      stats.files.add(c.file);
      if (stats.callersTotal <= MAX_CALLERS_PER_SYMBOL) cappedCallers.push(c);
    }
    const symbolStats: BlastSymbolStats[] = [...statsBySymbol].map(([viaSymbol, stats]) => ({
      viaSymbol,
      callersTotal: stats.callersTotal,
      callerFiles: [...stats.files],
    }));

    // Precomputed facts per caller file (endpoints + crons), so consumers can
    // attribute them to the changed symbol whose callers live in that file.
    const facts = await this.repo.getFileFacts(repoId, callerFiles);
    const endpoints = new Set<string>();
    const factsByFile: Record<string, { endpoints: string[]; crons: string[] }> = {};
    for (const f of facts) {
      factsByFile[f.filePath] = { endpoints: f.endpoints, crons: f.crons };
      for (const e of f.endpoints) endpoints.add(e);
    }

    return {
      changedSymbols,
      callers: cappedCallers,
      impactedEndpoints: [...endpoints],
      factsByFile,
      symbolStats,
      ...origin,
    };
  }

  /**
   * Serve the cached repo-map for the repo's last-indexed SHA. The map is only
   * rendered by the pipeline at `DEFAULT_REPO_MAP_TOKEN_BUDGET`; other budgets
   * (or an unindexed / partial-without-rank repo) miss and degrade cleanly.
   */
  async getRepoMap(repoId: string, tokenBudget?: number): Promise<RepoMapResult> {
    const degraded: RepoMapResult = {
      text: '',
      tokens: 0,
      cached: false,
      degraded: true,
      reason: 'no_data',
    };
    if (!this.container.config.repoIntelEnabled) {
      return { ...degraded, reason: 'flag_off' };
    }
    const state = await this.repo.tryGetIndexState(repoId);
    if (!state || !state.lastIndexedSha) return degraded;
    const budget = tokenBudget ?? DEFAULT_REPO_MAP_TOKEN_BUDGET;
    const hit = await this.repo.getRepoMapCache(repoId, state.lastIndexedSha, budget);
    if (!hit) return degraded;
    return { text: hit.mapText, tokens: hit.tokenCount, cached: true };
  }

  /** Percentile per path from `file_rank` (smart-diff / run-executor "top-N%"). */
  async getFileRank(repoId: string, paths: string[]): Promise<FileRankRow[]> {
    if (!this.container.config.repoIntelEnabled) return [];
    if (paths.length === 0) return [];
    return this.repo.getFileRankFor(repoId, paths);
  }

  /** Persistent symbol read-model (T2 columns) for the given files. */
  async getSymbolsInFiles(repoId: string, paths: string[]): Promise<SymbolRow[]> {
    if (!this.container.config.repoIntelEnabled) return [];
    if (paths.length === 0) return [];
    const rows = await this.repo.getSymbolRows(repoId, paths);
    return rows.map((r) => ({
      file: r.path,
      name: r.name,
      kind: r.kind,
      exported: r.exported,
      startLine: r.line ?? 0,
      endLine: r.endLine ?? r.line ?? 0,
      signature: r.signature,
    }));
  }

  /**
   * T1.3 — diff-scoped, best-effort callers-in-prompt fuel.
   *
   * For each symbol declared in a changed file (astgrep parseSymbols), find
   * cross-file callers via the EXISTING ripgrep-backed `container.codeIndex.
   * references()` (the same path blast already trusts), then label each caller
   * with its enclosing symbol + signature (astgrep parseSymbols of the caller
   * file). rank=0 until T3 wires file_rank.
   *
   * Skips type/interface symbols (no call sites). Returns at most `limit` rows,
   * deduped by (file, symbol, viaSymbol). Degraded gate: flag off, missing
   * clone, or empty input → `[]`.
   */
  async getCallerSignatures(
    repoId: string,
    changedFiles: string[],
    limit: number = MAX_CALLERS_PER_SYMBOL,
  ): Promise<SignatureRow[]> {
    if (!this.container.config.repoIntelEnabled) return [];
    if (changedFiles.length === 0) return [];

    const repo = await this.repo.getRepoBasics(repoId);
    if (!repo || !repo.clonePath) return [];

    // 1. Symbols declared in changed files. Filter to symbols that can BE
    //    called (function / method / class). Type/interface aliases have no
    //    call sites, so chasing references for them just wastes work.
    const declaredSymbols = new Map<string, { file: string; kind: string }>();
    for (const file of changedFiles) {
      if (!langForFile(file)) continue;
      const source = await readClone(repo.clonePath, file);
      if (source == null) continue;
      try {
        for (const s of parseSymbols(file, source)) {
          if (s.kind !== 'function' && s.kind !== 'method' && s.kind !== 'class') continue;
          // Dual-emit (Class.method + method): only store the bare name; the
          // qualified form would double-count callers.
          if (s.name.includes('.')) continue;
          if (!declaredSymbols.has(s.name)) {
            declaredSymbols.set(s.name, { file, kind: s.kind });
          }
        }
      } catch {
        // skip unparseable files — diff-scoped, never throw
      }
    }
    if (declaredSymbols.size === 0) return [];

    const ref: RepoRef = { owner: repo.owner, name: repo.name };
    const out: SignatureRow[] = [];
    const seen = new Set<string>();
    // Cache caller-file astgrep parses so we don't re-parse the same file per
    // referenced symbol.
    const callerSymbolsByFile = new Map<string, ReturnType<typeof parseSymbols>>();

    for (const [symbolName, decl] of declaredSymbols) {
      if (out.length >= limit) break;
      let refs;
      try {
        refs = await this.container.codeIndex.references(ref, symbolName);
      } catch {
        continue;
      }
      for (const r of refs) {
        if (out.length >= limit) break;
        if (r.fromPath === decl.file) continue; // skip self-references

        // Parse the caller file once; reuse for further symbols in this loop.
        let callerSyms = callerSymbolsByFile.get(r.fromPath);
        if (callerSyms === undefined) {
          if (!langForFile(r.fromPath)) {
            callerSymbolsByFile.set(r.fromPath, []);
            callerSyms = [];
          } else {
            const callerSrc = await readClone(repo.clonePath, r.fromPath);
            if (callerSrc == null) {
              callerSymbolsByFile.set(r.fromPath, []);
              callerSyms = [];
            } else {
              try {
                callerSyms = parseSymbols(r.fromPath, callerSrc);
              } catch {
                callerSyms = [];
              }
              callerSymbolsByFile.set(r.fromPath, callerSyms);
            }
          }
        }

        // Pick the enclosing top-level symbol (largest line ≤ ref.line, no
        // qualified names — match blast/helpers.ts callerName behavior).
        const enclosing = (callerSyms ?? [])
          .filter((s) => s.line <= r.line && !s.name.includes('.'))
          .sort((a, b) => b.line - a.line)[0];
        if (!enclosing) continue; // no enclosing symbol → no signature to emit
        const signature = enclosing.signature;
        if (!signature) continue;

        const dedupKey = `${r.fromPath}|${enclosing.name}|${symbolName}`;
        if (seen.has(dedupKey)) continue;
        seen.add(dedupKey);

        out.push({
          file: r.fromPath,
          symbol: enclosing.name,
          signature,
          rank: 0, // enriched from file_rank below (T3)
        });
      }
    }

    // T3: enrich each caller with its file's rank percentile so the prompt can
    // lead with the most important callers. No-op when no index exists yet.
    if (out.length > 0) {
      const files = [...new Set(out.map((o) => o.file))];
      const ranks = await this.repo.getFileRankFor(repoId, files);
      if (ranks.length > 0) {
        const byFile = new Map(ranks.map((r) => [r.path, r.percentile]));
        for (const o of out) o.rank = byFile.get(o.file) ?? 0;
        out.sort((a, b) => b.rank - a.rank);
      }
    }

    return out;
  }

  /**
   * T1.3 — diff-scoped phantom-API gate fuel.
   *
   * For each changed file: collect bare invocation heads (astgrep
   * parseInvocationHeads). A head is PHANTOM iff it is NOT declared in this
   * file, NOT imported in this file, NOT a JS/TS keyword, and NOT a known
   * runtime/builtin global. `declFile` is intentionally `null` in T1 — Tier 1
   * is ephemeral (no persistent decl_file column; that lands in T2).
   *
   * Degraded gate: flag off, missing clone, or no parseable files → `[]`.
   * NEVER throws — per-file parse errors are swallowed.
   */
  async getUnresolvedReferences(repoId: string, files: string[]): Promise<RefRow[]> {
    if (!this.container.config.repoIntelEnabled) return [];
    if (files.length === 0) return [];

    const repo = await this.repo.getRepoBasics(repoId);
    if (!repo || !repo.clonePath) return [];

    const out: RefRow[] = [];

    for (const file of files) {
      const ext = extname(file).toLowerCase();
      if (!(SUPPORTED_EXT as readonly string[]).includes(ext)) continue;

      const source = await readClone(repo.clonePath, file);
      if (source == null) continue;

      let declared: ReturnType<typeof parseSymbols>;
      let imports: ReturnType<typeof parseImports>;
      let heads: ReturnType<typeof parseInvocationHeads>;
      try {
        declared = parseSymbols(file, source);
        imports = parseImports(file, source);
        heads = parseInvocationHeads(file, source);
      } catch {
        // Tree-sitter is lenient but a napi-level failure shouldn't blow up
        // the whole gate. Skip the file (= "no phantoms here" — conservative).
        continue;
      }

      // Build the "declared-or-imported" name set. parseSymbols already emits
      // both qualified (`Class.method`) and bare (`method`) forms, so a method
      // declared anywhere in the file is resolvable as the bare invocation.
      const knownNames = new Set<string>();
      for (const s of declared) knownNames.add(s.name);
      for (const i of imports) knownNames.add(i.name);

      for (const head of heads) {
        if (knownNames.has(head.name)) continue;
        if (PHANTOM_GLOBALS_ALLOWLIST.has(head.name)) continue;
        out.push({
          refFile: file,
          refLine: head.line,
          symbolName: head.name,
          declFile: null, // T1: ephemeral
        });
      }
    }

    return out;
  }

  /** Top-N files by rank, minus tests/configs/migrations — conventions sample. */
  async getConventionSamples(repoId: string, n: number): Promise<string[]> {
    return this.getTopFilesByRank(repoId, n);
  }

  /**
   * Top-N file paths by rank DESC, dropping tests/configs/migrations and any
   * caller-supplied `exclude` substrings. Over-fetches by 10× before filtering
   * so the post-filter still yields N where possible.
   */
  async getTopFilesByRank(
    repoId: string,
    n: number,
    opts?: { exclude?: string[] },
  ): Promise<string[]> {
    if (!this.container.config.repoIntelEnabled) return [];
    if (n <= 0) return [];
    const exclude = opts?.exclude ?? [];
    const rows = await this.repo.getRankedPaths(repoId, Math.max(n * 10, 100));
    const out: string[] = [];
    for (const r of rows) {
      if (isJunkPath(r.path)) continue;
      if (exclude.some((e) => r.path.includes(e))) continue;
      out.push(r.path);
      if (out.length >= n) break;
    }
    return out;
  }

  /**
   * Dependency chains from the highest-ranked files (onboarding reading-path).
   * For each of the top roots, greedily follow the highest-ranked import target
   * up to BFS_DEPTH hops. Pure read over `file_edges` + `file_rank`.
   */
  async getCriticalPaths(repoId: string): Promise<string[][]> {
    if (!this.container.config.repoIntelEnabled) return [];
    const edges = await this.repo.getEdges(repoId);
    if (edges.length === 0) return [];

    const ranked = await this.repo.getRankedPaths(repoId, 100_000);
    const rankOf = new Map(ranked.map((r) => [r.path, r.rank]));

    // Adjacency importer → imported.
    const adj = new Map<string, string[]>();
    for (const e of edges) {
      const arr = adj.get(e.fromFile);
      if (arr) arr.push(e.toFile);
      else adj.set(e.fromFile, [e.toFile]);
    }

    const roots = ranked.slice(0, CRITICAL_PATH_ROOTS).map((r) => r.path);
    const paths: string[][] = [];
    const seenPaths = new Set<string>();
    for (const root of roots) {
      const chain = [root];
      const inChain = new Set(chain);
      let cur = root;
      for (let depth = 0; depth < BFS_DEPTH; depth += 1) {
        const next = (adj.get(cur) ?? [])
          .filter((t) => !inChain.has(t))
          .sort((a, b) => (rankOf.get(b) ?? 0) - (rankOf.get(a) ?? 0) || compareText(a, b))[0];
        if (!next) break;
        chain.push(next);
        inChain.add(next);
        cur = next;
      }
      if (chain.length < 2) continue;
      const key = chain.join('>');
      if (seenPaths.has(key)) continue;
      seenPaths.add(key);
      paths.push(chain);
    }
    return paths;
  }

  async getSourceFileStats(repoId: string): Promise<SourceFileStats | null> {
    const repo = await this.repo.getRepoBasics(repoId);
    return repo?.clonePath ? (await walkClone(repo.clonePath)).stats : null;
  }

  async getRepoFacts(repoId: string): Promise<RepoFacts> {
    if (!this.container.config.repoIntelEnabled) {
      return { files: [], facts: [], imports: [], available: { facts: false, graph: false } };
    }
    const [ranked, facts, edges, stats] = await Promise.all([
      this.repo.getRankedPaths(repoId, 100_000),
      this.repo.getFileFacts(repoId),
      this.repo.getEdges(repoId),
      this.repo.getIndexStats(repoId),
    ]);
    const stoppedEarly = stats.softBudgetReached === true;
    return {
      files: ranked.map((r) => r.path),
      facts: facts.map(({ filePath, endpoints, crons }) => ({ file: filePath, endpoints, crons })),
      imports: edges.map((e) => ({ from: e.fromFile, to: e.toFile })),
      available: {
        facts: !stoppedEarly || facts.length > 0,
        graph: !stoppedEarly && !stats.graphFailed,
      },
    };
  }

  async getComments(repoId: string, paths: string[]): Promise<CommentRow[]> {
    if (!this.container.config.repoIntelEnabled || paths.length === 0) return [];
    const repo = await this.repo.getRepoBasics(repoId);
    if (!repo?.clonePath) return [];
    const out: CommentRow[] = [];
    for (const file of paths) {
      const source = await readClone(repo.clonePath, file);
      if (source === null) continue;
      try {
        for (const comment of parseComments(file, source)) out.push({ file, ...comment });
      } catch {
        // A file the parser refuses has no comments for us.
      }
    }
    return out;
  }

  readStable<T>(
    repoId: string,
    read: () => Promise<T>,
    opts: { waitMs?: number } = {},
  ): Promise<T> {
    return readInQueue(repoId, read, opts.waitMs ?? STABLE_READ_WAIT_MS);
  }
}

/** How many top-ranked files seed `getCriticalPaths` dependency chains. */
const CRITICAL_PATH_ROOTS = 5;

/**
 * Path kinds excluded from rank-driven file samples (conventions/onboarding):
 * tests, configs, declaration files, migrations, generated dirs. Substring
 * match on the repo-relative path (kept deliberately simple + deterministic).
 */
const JUNK_PATH_PATTERNS = [
  '.test.',
  '.spec.',
  '.d.ts',
  '__tests__/',
  '__mocks__/',
  '/test/',
  '/tests/',
  '/migrations/',
  '/__fixtures__/',
  '.config.',
  'vitest.',
  'jest.',
  'eslint',
  'prettier',
] as const;

function isJunkPath(path: string): boolean {
  const lower = path.toLowerCase();
  return JUNK_PATH_PATTERNS.some((p) => lower.includes(p));
}

/** Locale-independent string order, so results don't depend on the machine. */
function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Enclosing top-level (bare-name) symbol for a line, from persistent rows. */
function enclosingFromRows(rows: FullSymbolRow[], line: number): string | null {
  const hit = rows
    .filter((s) => !s.name.includes('.') && (s.line ?? 0) <= line)
    .sort((a, b) => (b.line ?? 0) - (a.line ?? 0) || compareText(a.name, b.name))[0];
  return hit?.name ?? null;
}

// ---------------------------------------------------------------------------
// helpers — local to T1, replaced when blast/onboarding migrate to the facade.
// ---------------------------------------------------------------------------

/**
 * Best-effort: name the enclosing top-level symbol of a reference line. Mirrors
 * blast/helpers.ts callerName so we get the same caller labels.
 */
function enclosingSymbolName(
  allSymbols: CodeSymbol[],
  fromPath: string,
  line: number,
): string {
  const inFile = allSymbols
    .filter((s) => s.path === fromPath && s.line <= line && !s.name.includes('.'))
    .sort((a, b) => b.line - a.line);
  return inFile[0]?.name ?? fromPath.split('/').pop() ?? fromPath;
}

async function readClone(clonePath: string, file: string): Promise<string | null> {
  // S6 — containment-checked: a committed symlink can't read outside the clone.
  return readContainedFile(clonePath, file);
}
