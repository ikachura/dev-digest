import type { LLMProvider, PrIntentErrorCode, PrIntentRecord, PrIntentResponse } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { ConfigError, NotFoundError } from '../../platform/errors.js';
import type { PinoLike } from '../../platform/run-logger.js';
import { fetchPublicText } from '../../platform/safe-fetch.js';
import { SingleFlight } from '../../platform/single-flight.js';
import { resolveFeatureModel } from '../settings/feature-models.js';
import { INTENT_LLM, INTENT_SCHEMA_NAME, INTENT_SYSTEM_PROMPT, IntentErrorCode } from './constants.js';
import {
  applyIntentGate,
  buildIntentUserMessage,
  computeIntentInputHash,
  IntentExtraction,
  specsForReview,
  summarizeSources,
  type ResolvedSource,
} from './helpers.js';
import { docLinkRef, linkRefs, parseDocLinks, parseIssueLinks, type DocLink, type IssueLink } from './links.domain.js';
import {
  IntentRepository,
  type CachedIntent,
  type PullFileForIntent,
  type PullForIntent,
} from './repository.js';
import {
  resolveIntentSources,
  resolveLinkedIssues,
  toSourceRecords,
  type LinkedIssue,
} from './source-resolver.js';

/**
 * Intent layer (M3): why does this PR exist?
 *   get        → fresh cache (input hash matches) is returned with no network;
 *                otherwise compute (single-flight per PR).
 *   regenerate → forced compute.
 *   compute    → resolve the model + key (missing key → no_model_key, no
 *                outbound calls) → resolve sources (DB, issues, repo docs,
 *                external docs) → ONE structured call to the `review_intent` feature model →
 *                code gate → upsert → one pino line.
 *   getForReview → run pre-work: resolves sources once (for the review's
 *                `specs` slot), reuses them for a compute on a cache miss;
 *                never throws.
 * A failed compute is not an HTTP error (D4): cached record → `stale`,
 * none → `missing`, with `error`. Only an unknown PR is a 404.
 */

/** Shared by every IntentService instance (routes + review executor), D3. */
const inflight = new SingleFlight<string, PrIntentResponse>();

const MAX_ERROR_MESSAGE = 300;

/** What run pre-work gets from the intent layer. */
export type IntentForReview = {
  intent: PrIntentRecord | null;
  specs: string[];
  specsRead: string[];
  /** Parallel to `specsRead`: the repository path of a repo doc, null for other sources. */
  specPaths?: (string | null)[];
  cache: 'hit' | 'miss' | 'none';
  logLines: string[];
  error: { code: string; message: string } | null;
};

/** What the PR brief gets from the intent layer. */
export interface IntentForBrief {
  /** The saved intent, also when it is out of date. */
  intent: PrIntentRecord | null;
  /** The saved intent was made for the PR as it is now. */
  current: boolean;
  issues: LinkedIssue[];
}

export interface IntentServiceOptions {
  /** External doc fetcher (tests inject a stub). */
  fetchText?: typeof fetchPublicText;
}

interface IntentContext {
  workspaceId: string;
  pull: PullForIntent;
  files: PullFileForIntent[];
  commits: string[];
  issues: IssueLink[];
  docs: DocLink[];
  hash: string;
  cached: CachedIntent | undefined;
}

type IntentError = { code: PrIntentErrorCode; message: string };

/** The API record without the internal cache key. */
const publicRecord = (rec: CachedIntent): PrIntentRecord => {
  const { input_hash: _hash, ...rest } = rec;
  return rest;
};

const shortMessage = (err: unknown): string => {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.length > MAX_ERROR_MESSAGE ? `${msg.slice(0, MAX_ERROR_MESSAGE - 1)}…` : msg;
};

const formatCost = (cost: number | null | undefined, estimated: boolean | null | undefined): string =>
  cost === null || cost === undefined ? 'cost n/a' : `${estimated ? '~' : ''}$${cost.toFixed(6)}`;

const sourceLog = (sources: PrIntentRecord['sources']) =>
  (sources ?? []).map((s) => ({ kind: s.kind, ref: s.ref, status: s.status, chars: s.chars }));

export class IntentService {
  private repo: IntentRepository;
  private fetchText: typeof fetchPublicText;

  constructor(
    private container: Container,
    opts: IntentServiceOptions = {},
  ) {
    this.repo = new IntentRepository(container.db);
    this.fetchText = opts.fetchText ?? fetchPublicText;
  }

  /** GET: fresh cache, else compute. 404 when the PR is not in the workspace. */
  async get(workspaceId: string, prId: string, log: PinoLike): Promise<PrIntentResponse> {
    const ctx = await this.load(workspaceId, prId);
    if (ctx.cached && ctx.cached.input_hash === ctx.hash) {
      this.logHit(log, ctx.cached);
      return { intent: publicRecord(ctx.cached), state: 'fresh', error: null };
    }
    return this.compute(ctx, 'miss', log);
  }

  /** POST regenerate: forced compute (same failure semantics as get). */
  async regenerate(workspaceId: string, prId: string, log: PinoLike): Promise<PrIntentResponse> {
    const ctx = await this.load(workspaceId, prId);
    return this.compute(ctx, 'forced', log);
  }

  /** Run pre-work (D16): never throws. */
  async getForReview(workspaceId: string, prId: string, log: PinoLike): Promise<IntentForReview> {
    let ctx: IntentContext;
    let sources: ResolvedSource[];
    try {
      ctx = await this.load(workspaceId, prId);
      sources = await this.resolve(ctx);
    } catch (err) {
      const error: IntentError =
        err instanceof NotFoundError
          ? { code: IntentErrorCode.prNotFound, message: 'PR not found' }
          : { code: IntentErrorCode.llmFailed, message: shortMessage(err) };
      log.warn({ prId, errorCode: error.code }, 'intent unavailable');
      return {
        intent: null,
        specs: [],
        specsRead: [],
        cache: 'none',
        logLines: [`intent unavailable — ${error.message}; continuing without it`],
        error,
      };
    }

    const { specs, specsRead } = specsForReview(sources);
    const pathByRef = new Map(
      ctx.docs.flatMap((d) => (d.kind === 'repo_doc' ? [[docLinkRef(d), d.path] as const] : [])),
    );
    const specPaths = specsRead.map((ref) => pathByRef.get(ref) ?? null);
    const logLines = [summarizeSources(toSourceRecords(sources))];

    if (ctx.cached && ctx.cached.input_hash === ctx.hash) {
      this.logHit(log, ctx.cached);
      const rec = publicRecord(ctx.cached);
      logLines.push(`cached (generated ${rec.generated_at ?? 'earlier'})`);
      if (rec.basis && rec.confidence) logLines.push(`${rec.basis} · ${rec.confidence}`);
      return { intent: rec, specs, specsRead, specPaths, cache: 'hit', logLines, error: null };
    }

    const started = Date.now();
    const res = await this.compute(ctx, 'miss', log, sources);
    if (res.error || !res.intent) {
      const error = res.error ?? { code: IntentErrorCode.llmFailed, message: 'no intent' };
      logLines.push(`intent unavailable — ${error.message}; continuing without it`);
      return { intent: null, specs, specsRead, specPaths, cache: 'miss', logLines, error };
    }
    const rec = res.intent;
    logLines.push(
      `${rec.provider ?? '?'}/${rec.model ?? '?'} · ${rec.tokens_in ?? 0}→${rec.tokens_out ?? 0} tok · ` +
        `${formatCost(rec.cost_usd, rec.cost_estimated)} · ${Date.now() - started}ms`,
    );
    if (rec.basis && rec.confidence) logLines.push(`${rec.basis} · ${rec.confidence}`);
    return { intent: rec, specs, specsRead, specPaths, cache: 'miss', logLines, error: null };
  }

  /** The saved intent and the linked issues, read whole. Never derives an intent. */
  async factsForBrief(workspaceId: string, prId: string): Promise<IntentForBrief> {
    const { pull, issues, cached, hash } = await this.load(workspaceId, prId);
    return {
      intent: cached ? publicRecord(cached) : null,
      current: cached?.input_hash === hash,
      issues: await resolveLinkedIssues(
        { github: () => this.container.github() },
        { owner: pull.owner, name: pull.name },
        issues,
      ),
    };
  }

  // ---- internals -----------------------------------------------------------

  /** DB-only: the PR, its files/commits, detected links, cache key, cached row. */
  private async load(workspaceId: string, prId: string): Promise<IntentContext> {
    const pull = await this.repo.getPullForIntent(workspaceId, prId);
    if (!pull) throw new NotFoundError('PR not found');
    const [files, commits, cached] = await Promise.all([
      this.repo.listFiles(pull.id),
      this.repo.listCommitMessages(pull.id),
      this.repo.get(pull.id),
    ]);
    const repoName = { owner: pull.owner, name: pull.name };
    const issues = parseIssueLinks(pull.body ?? '', repoName);
    const docs = parseDocLinks(pull.body ?? '', repoName);
    const hash = computeIntentInputHash({
      title: pull.title,
      body: pull.body,
      branch: pull.branch,
      headSha: pull.headSha,
      links: linkRefs(issues, docs),
    });
    return { workspaceId, pull, files, commits, issues, docs, hash, cached };
  }

  private resolve(ctx: IntentContext): Promise<ResolvedSource[]> {
    return resolveIntentSources(
      {
        github: () => this.container.github(),
        cloneRoot: ctx.pull.clonePath,
        fetchText: this.fetchText,
      },
      {
        repo: { owner: ctx.pull.owner, name: ctx.pull.name },
        headSha: ctx.pull.headSha,
        title: ctx.pull.title,
        body: ctx.pull.body,
        branch: ctx.pull.branch,
        commits: ctx.commits,
        files: ctx.files,
        issueLinks: ctx.issues,
        docLinks: ctx.docs,
      },
    );
  }

  /** Single-flight per PR; resolves to a response, never rejects. */
  private compute(
    ctx: IntentContext,
    cache: 'miss' | 'forced',
    log: PinoLike,
    preResolved?: ResolvedSource[],
  ): Promise<PrIntentResponse> {
    return inflight.run(ctx.pull.id, () => this.computeNow(ctx, cache, log, preResolved));
  }

  private async computeNow(
    ctx: IntentContext,
    cache: 'miss' | 'forced',
    log: PinoLike,
    preResolved?: ResolvedSource[],
  ): Promise<PrIntentResponse> {
    const started = Date.now();
    const { pull } = ctx;
    const fail = (error: IntentError): PrIntentResponse => {
      log.warn(
        { prId: pull.id, cache, errorCode: error.code, durationMs: Date.now() - started },
        'intent unavailable',
      );
      return ctx.cached
        ? { intent: publicRecord(ctx.cached), state: 'stale', error }
        : { intent: null, state: 'missing', error };
    };

    try {
      // Model + key first: a missing key must cost zero outbound calls (GitHub,
      // PR-author-chosen URLs). Sources are resolved only once a model can run.
      const choice = await resolveFeatureModel(this.container, ctx.workspaceId, 'review_intent');

      let llm: LLMProvider;
      try {
        llm = await this.container.llm(choice.provider);
      } catch (err) {
        if (err instanceof ConfigError) {
          return fail({
            code: IntentErrorCode.noModelKey,
            message: `No ${choice.provider} API key is configured — add one in Settings → API keys or pick another model.`,
          });
        }
        throw err;
      }

      const sources = preResolved ?? (await this.resolve(ctx));
      const records = toSourceRecords(sources);

      const result = await llm.completeStructured({
        model: choice.model,
        schema: IntentExtraction,
        schemaName: INTENT_SCHEMA_NAME,
        messages: [
          { role: 'system', content: INTENT_SYSTEM_PROMPT },
          {
            role: 'user',
            content: buildIntentUserMessage({
              title: pull.title,
              branch: pull.branch,
              body: pull.body,
              commits: ctx.commits,
              files: ctx.files,
              sources,
            }),
          },
        ],
        ...INTENT_LLM,
        sessionId: `${pull.owner}/${pull.name}#${pull.number}:intent`,
      });

      const intent = applyIntentGate(result.data, {
        body: pull.body,
        sources: records,
        changedFiles: ctx.files.map((f) => f.path),
      });
      const saved = await this.repo.upsert(pull.id, {
        ...intent,
        model: result.model,
        provider: choice.provider,
        tokens_in: result.tokensIn,
        tokens_out: result.tokensOut,
        cost_usd: result.costUsd,
        cost_estimated: result.costEstimated ?? false,
        input_hash: ctx.hash,
      });
      log.info(
        {
          prId: pull.id,
          cache,
          model: result.model,
          provider: choice.provider,
          sources: sourceLog(records),
          tokensIn: result.tokensIn,
          tokensOut: result.tokensOut,
          costUsd: result.costUsd,
          durationMs: Date.now() - started,
        },
        'intent computed',
      );
      return { intent: publicRecord(saved), state: 'fresh', error: null };
    } catch (err) {
      return fail({ code: IntentErrorCode.llmFailed, message: shortMessage(err) });
    }
  }

  private logHit(log: PinoLike, cached: CachedIntent): void {
    log.info(
      {
        prId: cached.pr_id,
        cache: 'hit',
        model: cached.model,
        provider: cached.provider,
        sources: sourceLog(cached.sources),
        tokensIn: cached.tokens_in,
        tokensOut: cached.tokens_out,
        costUsd: cached.cost_usd,
        durationMs: 0,
      },
      'intent cache hit',
    );
  }
}
