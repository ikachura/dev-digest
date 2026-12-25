/**
 * Pure mapper: the facade's flat `BlastResult` → the `BlastRadius` contract, with
 * callers grouped by changed symbol. No HTTP/DB imports.
 */
import type { BlastFileFacts, BlastRadius, BlastTotals, DownstreamImpact } from '@devdigest/shared';
import type { BlastCallerRow, BlastResult } from '../repo-intel/types.js';
import { matchesGlob } from '../smart-diff/classify.domain.js';
import {
  NO_FILES_SUMMARY,
  NO_INDEX_SUMMARY,
  PARTIAL_INDEX_NOTE,
  TEST_FILE_PATTERNS,
} from './constants.js';

/** "METHOD /path"; regex extraction also yields client calls with a full URL. */
const ENDPOINT_SHAPE = /^[A-Z]+ \/\S*$/;

export function isTestFile(path: string): boolean {
  return TEST_FILE_PATTERNS.some((glob) => matchesGlob(path, glob));
}

export function isRealEndpoint(endpoint: string): boolean {
  return ENDPOINT_SHAPE.test(endpoint) && !endpoint.includes('${');
}

/** Locale-independent string order. */
function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortedUnique(values: Iterable<string>): string[] {
  return [...new Set(values)].sort(compareText);
}

/** Changed symbol → callers. Keyed by bare name in a Map: names can be `constructor`. */
interface SymbolGroup {
  symbol: string;
  callers: BlastCallerRow[];
  callersTotal: number;
  callerFiles: string[];
}

function groupBySymbol(result: BlastResult): SymbolGroup[] {
  const declaredIn = new Map<string, Set<string>>();
  for (const s of result.changedSymbols) {
    const files = declaredIn.get(s.name);
    if (files) files.add(s.file);
    else declaredIn.set(s.name, new Set([s.file]));
  }
  /**
   * The declaring file is not its own caller. With two declaring files the bare name
   * doesn't say which one is meant, so the caller stays.
   */
  const isSelf = (symbol: string, file: string): boolean => {
    const files = declaredIn.get(symbol);
    return files?.size === 1 && files.has(file);
  };

  const callersBySymbol = new Map<string, BlastCallerRow[]>();
  for (const c of result.callers) {
    const rows = callersBySymbol.get(c.viaSymbol);
    if (rows) rows.push(c);
    else callersBySymbol.set(c.viaSymbol, [c]);
  }
  const statsBySymbol = new Map((result.symbolStats ?? []).map((s) => [s.viaSymbol, s]));

  const groups: SymbolGroup[] = [];
  for (const [symbol, rows] of callersBySymbol) {
    const callers = rows.filter((c) => !isSelf(symbol, c.file));
    if (callers.length === 0) continue;
    const stats = statsBySymbol.get(symbol);
    const files = stats?.callerFiles ?? rows.map((c) => c.file);
    groups.push({
      symbol,
      callers,
      callersTotal: (stats?.callersTotal ?? rows.length) - (rows.length - callers.length),
      callerFiles: sortedUnique(files.filter((f) => !isSelf(symbol, f))),
    });
  }
  return groups;
}

/** Facts of non-test files with real endpoints or crons only. */
function cleanFacts(result: BlastResult): Map<string, BlastFileFacts> {
  const facts = new Map<string, BlastFileFacts>();
  for (const [file, raw] of Object.entries(result.factsByFile ?? {})) {
    if (isTestFile(file)) continue;
    const endpoints = sortedUnique(raw.endpoints.filter(isRealEndpoint));
    const crons = sortedUnique(raw.crons);
    if (endpoints.length > 0 || crons.length > 0) facts.set(file, { file, endpoints, crons });
  }
  return facts;
}

/** Production callers first, then the most important files. */
function sortCallers(callers: BlastCallerRow[]): BlastCallerRow[] {
  return [...callers].sort(
    (a, b) =>
      Number(isTestFile(a.file)) - Number(isTestFile(b.file)) ||
      b.rank - a.rank ||
      compareText(a.file, b.file) ||
      a.line - b.line,
  );
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function summarize(totals: BlastTotals, partial: boolean): string {
  const text = `${plural(totals.symbols, 'symbol')} changed, ${plural(totals.callers, 'caller')}, ${plural(totals.endpoints, 'endpoint')}, ${plural(totals.crons, 'cron')}.`;
  return partial ? `${text} ${PARTIAL_INDEX_NOTE}` : text;
}

/** The PR has no stored files, so there is nothing to look up. */
export function noFilesBlastRadius(): BlastRadius {
  return {
    changed_symbols: [],
    downstream: [],
    summary: NO_FILES_SUMMARY,
    changed_files: 0,
    totals: null,
    file_facts: [],
    degraded: false,
    reason: null,
    indexed_sha: null,
  };
}

/** Without an index the impact is unknown: `totals` is null, never zeros. */
function noIndexBlastRadius(changedFiles: number, result: BlastResult): BlastRadius {
  return {
    changed_symbols: [],
    downstream: [],
    summary: NO_INDEX_SUMMARY,
    changed_files: changedFiles,
    totals: null,
    file_facts: [],
    degraded: true,
    reason: result.reason ?? 'no_data',
    indexed_sha: null,
  };
}

export function buildBlastRadius(changedFiles: number, result: BlastResult): BlastRadius {
  if (changedFiles === 0) return noFilesBlastRadius();
  const partial = result.degraded === true && result.reason === 'index_partial';
  if (result.degraded && !partial) return noIndexBlastRadius(changedFiles, result);

  const facts = cleanFacts(result);
  const factFiles = new Set<string>();
  const ranked = groupBySymbol(result).map((group) => {
    const groupFacts = group.callerFiles.flatMap((file) => facts.get(file) ?? []);
    for (const f of groupFacts) factFiles.add(f.file);
    const impact: DownstreamImpact = {
      symbol: group.symbol,
      callers: sortCallers(group.callers).map((c) => ({
        name: c.symbol,
        file: c.file,
        line: c.line,
      })),
      callers_total: group.callersTotal,
      endpoints_affected: sortedUnique(groupFacts.flatMap((f) => f.endpoints)),
      crons_affected: sortedUnique(groupFacts.flatMap((f) => f.crons)),
    };
    const maxRank = group.callers.reduce((max, c) => Math.max(max, c.rank), 0);
    return { impact, maxRank, callersTotal: group.callersTotal };
  });
  ranked.sort(
    (a, b) =>
      b.maxRank - a.maxRank ||
      b.impact.endpoints_affected.length - a.impact.endpoints_affected.length ||
      b.callersTotal - a.callersTotal ||
      compareText(a.impact.symbol, b.impact.symbol),
  );
  const downstream = ranked.map((r) => r.impact);

  const totals: BlastTotals = {
    symbols: result.changedSymbols.length,
    callers: ranked.reduce((sum, r) => sum + r.callersTotal, 0),
    endpoints: new Set(downstream.flatMap((d) => d.endpoints_affected)).size,
    crons: new Set(downstream.flatMap((d) => d.crons_affected)).size,
  };

  return {
    changed_symbols: result.changedSymbols.map((s) => ({
      name: s.name,
      file: s.file,
      kind: s.kind,
    })),
    downstream,
    summary: summarize(totals, partial),
    changed_files: changedFiles,
    totals,
    file_facts: [...facts.values()]
      .filter((f) => factFiles.has(f.file))
      .sort((a, b) => compareText(a.file, b.file)),
    degraded: partial,
    reason: partial ? 'index_partial' : null,
    indexed_sha: result.indexedSha ?? null,
  };
}
