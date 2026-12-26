import type { AgentColumn, FindingGroup, FindingRecord, Severity } from '@devdigest/shared';
import { COMMON_WORDS, MIN_TITLE_SIMILARITY, SEVERITY_ORDER } from './constants.js';

/** Which findings of the agents are about the same place, and who flagged it (SPEC-08 AC-24..AC-29). */

interface Entry {
  runId: string;
  finding: FindingRecord;
  words: Set<string>;
}

/**
 * Groups of the findings of the finished agents. Accepting or dismissing a finding
 * is not looked at, so a decision never changes a group.
 */
export function groupFindings(columns: readonly AgentColumn[]): FindingGroup[] {
  const done = columns.filter((c) => c.status === 'done');
  const entries = done
    .flatMap((c) =>
      c.findings.map((finding): Entry => ({ runId: c.run_id, finding, words: titleWords(finding.title) })),
    )
    // Most severe first, so the first entry of a group gives its title and severity.
    .sort((a, b) => compareFindings(a.finding, b.finding));
  const runIds = done.map((c) => c.run_id);
  return joinLinked(entries)
    .map((group) => toGroup(group, runIds))
    .sort(compareGroups);
}

/** The different words of a title, without case, punctuation and common words. */
export function titleWords(title: string): Set<string> {
  const words = title.toLowerCase().split(/[^\p{L}\p{N}]+/u);
  return new Set(words.filter((w) => w !== '' && !COMMON_WORDS.has(w)));
}

/** Shared words / words of the shorter title, 0..1; 0 when a title has no words. */
export function titleSimilarity(a: string, b: string): number {
  return wordSimilarity(titleWords(a), titleWords(b));
}

/** By severity, file, line and id. */
export function compareFindings(a: FindingRecord, b: FindingRecord): number {
  return (
    severityRank(a.severity) - severityRank(b.severity) ||
    a.file.localeCompare(b.file) ||
    a.start_line - b.start_line ||
    a.id.localeCompare(b.id)
  );
}

function wordSimilarity(a: Set<string>, b: Set<string>): number {
  const [short, long] = a.size <= b.size ? [a, b] : [b, a];
  if (short.size === 0) return 0;
  return [...short].filter((w) => long.has(w)).length / short.size;
}

function areLinked(a: Entry, b: Entry): boolean {
  const [linesA, linesB] = [linesOf(a.finding), linesOf(b.finding)];
  return (
    a.finding.file === b.finding.file &&
    linesA.start <= linesB.end &&
    linesB.start <= linesA.end &&
    (a.finding.category === b.finding.category ||
      wordSimilarity(a.words, b.words) >= MIN_TITLE_SIMILARITY)
  );
}

/** Entries linked directly or through others, each group in the order of the entries. */
function joinLinked(entries: readonly Entry[]): Entry[][] {
  let groups: Entry[][] = [];
  for (const entry of entries) {
    const linked = groups.filter((g) => g.some((other) => areLinked(entry, other)));
    if (linked.length === 0) {
      groups.push([entry]);
      continue;
    }
    const joined = new Set([...linked.flat(), entry]);
    groups = groups.filter((g) => !linked.includes(g));
    groups.push(entries.filter((e) => joined.has(e)));
  }
  return groups;
}

function toGroup(group: readonly Entry[], runIds: readonly string[]): FindingGroup {
  const { file, title, severity } = group[0]!.finding;
  const lines = group.map((e) => linesOf(e.finding));
  const takes = runIds.map((runId) => {
    const own = group.filter((e) => e.runId === runId).map((e) => e.finding);
    return { run_id: runId, severity: own[0]?.severity ?? null, finding_ids: own.map((f) => f.id) };
  });
  return {
    file,
    start_line: Math.min(...lines.map((l) => l.start)),
    end_line: Math.max(...lines.map((l) => l.end)),
    title,
    severity,
    // A take without a finding has the severity null, which differs from the others.
    is_conflict: takes.some((take) => take.severity !== severity),
    takes,
  };
}

function compareGroups(a: FindingGroup, b: FindingGroup): number {
  return (
    flaggedBy(b) - flaggedBy(a) ||
    severityRank(a.severity) - severityRank(b.severity) ||
    a.file.localeCompare(b.file) ||
    a.start_line - b.start_line
  );
}

function flaggedBy(group: FindingGroup): number {
  return group.takes.filter((take) => take.severity !== null).length;
}

/** The grounding gate also accepts a finding whose lines are in the wrong order. */
function linesOf({ start_line, end_line }: FindingRecord): { start: number; end: number } {
  return { start: Math.min(start_line, end_line), end: Math.max(start_line, end_line) };
}

function severityRank(severity: Severity): number {
  return SEVERITY_ORDER.indexOf(severity);
}
