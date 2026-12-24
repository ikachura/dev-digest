import type { Severity } from '@devdigest/shared';
import type {
  AgentInfo,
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

export function formatNotReviewed(pr: string, agentName?: string): string {
  const by = agentName ? ` by ${cleanName(agentName)}` : '';
  return JSON.stringify({
    status: 'not_reviewed',
    pr,
    message: `No finished review${by} on this pull request, so nothing is known about its quality. Use run_agent_on_pr.`,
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

export function formatBlastRadiusStub(): string {
  return JSON.stringify({
    status: 'not_implemented',
    message:
      "Blast radius is not implemented in DevDigest yet. This is NOT a 'no impact' result: impact is unknown. " +
      'Search for callers of the changed symbols yourself.',
  });
}

// ---- errors ---------------------------------------------------------------

export function formatError(message: string, extra: { status?: string; runId?: string } = {}): string {
  return JSON.stringify({
    status: extra.status ?? 'error',
    ...(extra.runId ? { run_id: extra.runId } : {}),
    message: clean(message, 4000),
  });
}
