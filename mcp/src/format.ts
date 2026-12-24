import type { BlastIndexReason, Severity } from '@devdigest/shared';
import type {
  AgentInfo,
  BlastInfo,
  ConventionItem,
  ConventionsInfo,
  FindingInfo,
  ReviewInfo,
  RunInfo,
} from './api-client.js';

/**
 * Pure DTO → compact tool output. Every string that comes from the API is
 * untrusted (model output, PR text, repo content): it goes through `clean`
 * and leaves only as a JSON string value.
 */

/** Upper bound for one tool result, in characters of the serialised JSON. */
export const MAX_RESULT_CHARS = 24_000;

const MAX_AGENTS = 50;
const MAX_NAME = 120;
const MAX_PATH = 300;
const MAX_ERROR = 300;

// ---- text safety ----------------------------------------------------------

// Escape sequences: OSC and DCS/SOS/PM/APC strings with their payload, CSI, two-character ones.
const ANSI =
  // eslint-disable-next-line no-control-regex
  /(?:\x1b\]|\x9d)[^\x07\x1b\x9c]*(?:\x07|\x1b\\|\x9c)|(?:\x1b[PX^_]|[\x90\x98\x9e\x9f])[^\x1b\x9c]*(?:\x1b\\|\x9c)|(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]|\x1b[ -/]*[0-Z\\^-~]/g;
// Zero-width characters, bidi controls, Unicode tags, variation selectors, fillers.
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\p{Bidi_Control}\u{E0000}-\u{E0FFF}]/gu;

/** Remove control, ANSI, zero-width and bidi characters; keep `\n` and `\t`. */
export function sanitize(text: string): string {
  return text
    .replace(INVISIBLE, '')
    .replace(ANSI, '')
    .replace(/\r\n?|[\u2028\u2029\u0085]/g, '\n')
    .replace(/(?![\n\t])\p{Cc}/gu, '')
    .replace(/\p{Cs}/gu, '\uFFFD'); // with the u flag this matches lone surrogates only
}

/** Cut to `max` UTF-16 units (ellipsis included) without splitting a surrogate pair. */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  let end = max - 1;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return `${text.slice(0, end).trimEnd()}…`;
}

/** One-line untrusted text: sanitised first, then capped. */
export function clean(text: string, max: number): string {
  return truncate(sanitize(text).replace(/\s+/g, ' ').trim(), max);
}

/** Multi-line untrusted text (markdown): line breaks survive. */
function cleanBlock(text: string, max: number): string {
  return truncate(sanitize(text).trim(), max);
}

export function cleanName(name: string): string {
  return clean(name, MAX_NAME);
}

// ---- size limit -----------------------------------------------------------

/**
 * Serialise with as many leading `items` as fit into MAX_RESULT_CHARS. `build`
 * gets the kept items and how many of `items` were dropped.
 */
function fit<T>(items: readonly T[], build: (kept: readonly T[], dropped: number) => object): string {
  for (let count = items.length; ; count -= 1) {
    const text = JSON.stringify(build(items.slice(0, count), items.length - count));
    if (text.length <= MAX_RESULT_CHARS || count === 0) return text;
  }
}

function location(file: string, start: number | null | undefined, end: number | null | undefined): string {
  const path = clean(file, MAX_PATH);
  if (start == null) return path;
  return end == null || end === start ? `${path}:${start}` : `${path}:${start}-${end}`;
}

// ---- list_agents ----------------------------------------------------------

export function formatAgents(agents: readonly AgentInfo[]): string {
  const items = agents.slice(0, MAX_AGENTS).map((a) => ({
    id: a.id,
    name: cleanName(a.name),
    description: clean(a.description, 160),
    model: clean(a.model, MAX_NAME),
    enabled: a.enabled,
    blocks_on: a.ci_fail_on,
    skills: a.skill_count ?? null,
  }));
  return fit(items, (kept) => ({ agents: kept, total: agents.length }));
}

// ---- reviews --------------------------------------------------------------

const SEVERITY_RANK: Record<Severity, number> = { CRITICAL: 0, WARNING: 1, SUGGESTION: 2 };

export interface FindingsOptions {
  minSeverity: Severity;
  limit: number;
  detail: 'concise' | 'full';
}

export interface ReviewContext {
  /** `owner/name#number` */
  pr: string;
  review: ReviewInfo;
  /** The run behind the review; seeded reviews have none. */
  run: RunInfo | null;
  /** Set by `run_agent_on_pr` only. */
  started?: 'new' | 'joined';
  /** A run still in progress whose review will be newer than this one. */
  pendingRunId?: string;
  /** A failed or cancelled run that is newer than this review. */
  lastRun?: RunInfo;
}

const endedAs = (run: RunInfo): string => (run.status === 'cancelled' ? 'was cancelled' : 'failed');

/** A run that ended without a review, next to the result it did not replace. */
function formatLastRun(run: RunInfo): object {
  return {
    run_id: run.run_id,
    agent: run.agent_name ? cleanName(run.agent_name) : null,
    status: run.status,
    reason:
      run.status === 'cancelled'
        ? (run.error && clean(run.error, MAX_ERROR)) || 'cancelled in DevDigest'
        : runErrorText(run.error),
  };
}

function formatFinding(f: FindingInfo, detail: FindingsOptions['detail']): object {
  const base = {
    severity: f.severity,
    category: f.category,
    title: clean(f.title, 160),
    at: location(f.file, f.start_line, f.end_line),
  };
  if (detail === 'concise') return { ...base, why: clean(f.rationale, 240) };
  return {
    ...base,
    why: cleanBlock(f.rationale, 2000),
    ...(f.suggestion ? { fix: cleanBlock(f.suggestion, 1000) } : {}),
    confidence: f.confidence,
  };
}

export function formatReview(ctx: ReviewContext, opts: FindingsOptions): string {
  const { review, run } = ctx;
  const open = review.findings.filter((f) => f.dismissed_at === null);
  const count = (severity: Severity): number => open.filter((f) => f.severity === severity).length;
  const matching = open
    .filter((f) => SEVERITY_RANK[f.severity] <= SEVERITY_RANK[opts.minSeverity])
    .sort(
      (a, b) =>
        SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
        b.confidence - a.confidence ||
        a.file.localeCompare(b.file) ||
        a.start_line - b.start_line,
    );
  const shown = matching.slice(0, opts.limit).map((f) => formatFinding(f, opts.detail));
  const agent = review.agent_name ?? run?.agent_name;

  return fit(shown, (kept) => ({
    status: 'done',
    ...(ctx.started ? { started: ctx.started } : {}),
    ...(ctx.lastRun
      ? {
          last_run: formatLastRun(ctx.lastRun),
          message:
            `The latest ended run ${endedAs(ctx.lastRun)} (see last_run). ` +
            'This review is older than that run, not its result. Tell the user the reason before starting another run.',
        }
      : {}),
    pr: ctx.pr,
    run_id: review.run_id,
    agent: agent ? cleanName(agent) : null,
    verdict: review.verdict,
    score: review.score,
    blockers: run?.blockers ?? null,
    summary: clean(review.summary ?? '', 400),
    counts: {
      critical: count('CRITICAL'),
      warning: count('WARNING'),
      suggestion: count('SUGGESTION'),
    },
    findings: kept,
    omitted: matching.length - kept.length,
    dismissed: review.findings.length - open.length,
    cost_usd: run?.cost_usd ?? null,
    duration_s: run?.duration_ms == null ? null : Math.round(run.duration_ms / 1000),
    ...(ctx.pendingRunId ? { pending_run_id: ctx.pendingRunId } : {}),
  }));
}

export function formatRunning(runId: string): string {
  return JSON.stringify({
    status: 'running',
    run_id: runId,
    message:
      'Still running. Call get_findings with this run_id in about a minute; do not start another run.',
  });
}

export function formatNotReviewed(pr: string, agentName?: string, lastRun?: RunInfo): string {
  const by = agentName ? ` by ${cleanName(agentName)}` : '';
  const next = lastRun
    ? `The latest ended run ${endedAs(lastRun)} (see last_run): tell the user the reason before starting another run.`
    : 'Use run_agent_on_pr.';
  return JSON.stringify({
    status: 'not_reviewed',
    pr,
    ...(lastRun ? { last_run: formatLastRun(lastRun) } : {}),
    message: `No finished review${by} on this pull request, so nothing is known about its quality. ${next}`,
  });
}

/** The reason of a failed run, for an error message. */
export function runErrorText(error: string | null): string {
  return (error && clean(error, MAX_ERROR)) || 'no reason recorded; the API may have restarted';
}

// ---- get_conventions ------------------------------------------------------

export type ConventionFilter = 'accepted' | 'pending' | 'all';

const statusOf = (c: ConventionItem): 'accepted' | 'pending' | 'rejected' =>
  c.status ?? (c.accepted ? 'accepted' : 'pending');

/** Keeps the API order: accepted, pending, rejected, then confidence. */
export function formatConventions(
  repo: string,
  list: ConventionsInfo,
  opts: { status: ConventionFilter; limit: number },
): string {
  // The API derives last_scan_at from stored rows, so an empty scan looks like no scan.
  if (list.items.length === 0 && list.last_scan_at === null) {
    return JSON.stringify({
      status: 'not_scanned',
      repo,
      message:
        'No conventions are stored for this repository: it was not scanned, or the scan found none. ' +
        'Ask the user to run the scan on the Conventions page in DevDigest.',
    });
  }
  const counts = { accepted: 0, pending: 0, rejected: 0 };
  for (const c of list.items) counts[statusOf(c)] += 1;

  const matching = list.items.filter((c) => opts.status === 'all' || statusOf(c) === opts.status);
  const shown = matching.slice(0, opts.limit).map((c) => ({
    rule: clean(c.rule, 300),
    evidence: location(c.evidence_path, c.evidence_start_line, c.evidence_end_line),
    confidence: c.confidence,
    ...(opts.status === 'all' ? { status: statusOf(c) } : {}),
  }));

  let message: string | undefined;
  if (matching.length === 0) {
    message = `No ${opts.status} conventions in this repository.`;
    if (opts.status === 'accepted' && counts.pending > 0) {
      message =
        `No conventions are accepted yet; ${counts.pending} are waiting for review by the user. ` +
        'Call again with status:"pending" to see them; treat them as unconfirmed.';
    }
  }
  return fit(shown, (kept) => ({
    repo,
    last_scan_at: list.last_scan_at,
    ...(message ? { message } : {}),
    conventions: kept,
    counts,
    omitted: matching.length - kept.length,
  }));
}

// ---- get_blast_radius -----------------------------------------------------

const MAX_CALLERS = 20;
const MAX_FACTS = 20;
const MAX_SYMBOL_FILES = 5;
const MAX_WITHOUT_CALLERS = 20;
const MAX_FACT = 200;

const BLAST_NOTE =
  'Direct callers on the default branch at indexed_sha, not on the PR head. ' +
  'Static analysis: a missing caller is not proof of no impact.';

const SEARCH_YOURSELF = 'Until then, search for callers of the changed symbols yourself.';
const REBUILD =
  'Ask the user to rebuild the index from the Blast radius card of this pull request in DevDigest ' +
  `(possible only when DevDigest has a local copy of the repository). ${SEARCH_YOURSELF}`;

const NO_INDEX_HELP: Record<BlastIndexReason, string> = {
  no_data: `the repository is not indexed. ${REBUILD}`,
  index_failed: `the last indexing run failed. ${REBUILD}`,
  index_partial: `the repository index is not usable. ${REBUILD}`,
  flag_off:
    'indexing is turned off in DevDigest. Ask the user to set REPO_INTEL_ENABLED on the API and restart it. ' +
    SEARCH_YOURSELF,
  repo_too_large: 'the repository is too large to index. Search for callers of the changed symbols yourself.',
};

/** At most MAX_FACTS cleaned values under `key`; nothing at all for an empty list. */
function facts(key: 'endpoints' | 'crons', values: readonly string[]): object {
  if (values.length === 0) return {};
  const omitted = values.length - MAX_FACTS;
  return {
    [key]: values.slice(0, MAX_FACTS).map((v) => clean(v, MAX_FACT)),
    ...(omitted > 0 ? { [`omitted_${key}`]: omitted } : {}),
  };
}

/** Unknown impact (`no_index`, `no_files`) must never read like "no impact". */
export function formatBlastRadius(pr: string, blast: BlastInfo, opts: { limit: number }): string {
  if (blast.changed_files === 0) {
    return JSON.stringify({
      status: 'no_files',
      pr,
      totals: null,
      message:
        "Impact is unknown, NOT 'no impact': DevDigest has no changed files for this pull request. " +
        'Ask the user to check the GitHub token in DevDigest Settings, then call again.',
    });
  }
  if (blast.totals == null) {
    const reason = blast.reason ?? 'no_data';
    return JSON.stringify({
      status: 'no_index',
      reason,
      pr,
      totals: null,
      message: `Impact is unknown, NOT 'no impact': ${NO_INDEX_HELP[reason]}`,
    });
  }

  // Keyed by bare name, as in the API. A Map: names can be `constructor`.
  const filesByName = new Map<string, Set<string>>();
  for (const { name, file } of blast.changed_symbols) {
    const files = filesByName.get(name);
    if (files) files.add(file);
    else filesByName.set(name, new Set([file]));
  }
  const called = new Set(blast.downstream.map((d) => d.symbol));
  const withoutCallers = [...filesByName.keys()].filter((name) => !called.has(name));

  const shown = blast.downstream.slice(0, opts.limit).map((d) => {
    const files = [...(filesByName.get(d.symbol) ?? [])];
    return {
      symbol: cleanName(d.symbol),
      files: files.slice(0, MAX_SYMBOL_FILES).map((f) => clean(f, MAX_PATH)),
      ...(files.length > MAX_SYMBOL_FILES ? { omitted_files: files.length - MAX_SYMBOL_FILES } : {}),
      callers_total: d.callers_total ?? d.callers.length,
      callers: d.callers
        .slice(0, MAX_CALLERS)
        .map((c) => `${location(c.file, c.line, null)} (${cleanName(c.name)})`),
      ...facts('endpoints', d.endpoints_affected),
      ...facts('crons', d.crons_affected),
    };
  });

  return fit(shown, (kept) => ({
    status: blast.degraded ? 'partial' : 'ready',
    ...(blast.degraded ? { reason: blast.reason ?? 'index_partial' } : {}),
    pr,
    summary: clean(blast.summary, 400),
    totals: blast.totals,
    indexed_sha: blast.indexed_sha ? clean(blast.indexed_sha, 64) : null,
    note: BLAST_NOTE,
    ...(blast.changed_symbols.length === 0
      ? {
          message:
            "No indexed symbols in the changed files, so this is NOT a 'no impact' result: docs, config and code " +
            'that exists only in this pull request are not in the index.',
        }
      : {}),
    symbols: kept,
    omitted_symbols: blast.downstream.length - kept.length,
    without_callers: withoutCallers.slice(0, MAX_WITHOUT_CALLERS).map(cleanName),
    // Declarations, like totals.symbols and the web UI: one name in two files counts twice.
    without_callers_total: blast.changed_symbols.filter((s) => !called.has(s.name)).length,
  }));
}

// ---- errors ---------------------------------------------------------------

export function formatError(message: string, extra: { status?: string; runId?: string } = {}): string {
  return JSON.stringify({
    status: extra.status ?? 'error',
    ...(extra.runId ? { run_id: extra.runId } : {}),
    message: clean(message, 4000),
  });
}
