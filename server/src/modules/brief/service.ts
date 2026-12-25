import type {
  BriefMissing,
  LLMProvider,
  PrBrief,
  PrBriefFailure,
  PrBriefState,
  Provider,
} from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import { loadPromptTemplate } from '../../platform/prompts.js';
import type { PinoLike } from '../../platform/run-logger.js';
import { SingleFlight } from '../../platform/single-flight.js';
import { BlastService } from '../blast/service.js';
import { IntentService } from '../intent/service.js';
import { reasonOfError } from '../onboarding/answer.domain.js';
import { ProjectContextService } from '../project-context/service.js';
import { resolveFeatureModel } from '../settings/feature-models.js';
import { applyAnswer, BriefAnswer } from './answer.domain.js';
import { BRIEF_LLM, BRIEF_PROMPT_FILE, BRIEF_SCHEMA_NAME } from './constants.js';
import { allowedFiles, uniqueFiles, type BriefFile } from './known-lines.domain.js';
import { buildBriefMessages, type BriefFacts } from './message.domain.js';
import { BriefRepository, type PullForBrief } from './repository.js';

/**
 * PR Brief (SPEC-03): one model call writes it from saved facts, code confirms every
 * file and line of the answer. Made only on request; a failed generation leaves the
 * saved brief alone and is not an HTTP error.
 */

/** Process-wide: a second request for the same PR gets the result of the running one. */
const inflight = new SingleFlight<string, PrBriefState>();

/** The fields of the one log record per generation; no text of facts, answer or errors. */
interface RunRecord {
  prId: string;
  result: 'brief' | 'failed';
  /** Answers asked for; a request that the provider client sends again is the same call. */
  modelCalls: 0 | 1;
  provider: Provider | null;
  model: string | null;
  inputTokens: number | null;
  tokensIn: number | null;
  tokensOut: number | null;
  costUsd: number | null;
  reason: PrBriefFailure | null;
}

type Outcome = { brief: PrBrief; failure: null } | { brief: null; failure: PrBriefFailure };

const failed = (failure: PrBriefFailure): Outcome => ({ brief: null, failure });

/** The facts for the model, and what could not be collected. */
interface Collected {
  facts: BriefFacts;
  missing: BriefMissing[];
}

export class BriefService {
  private readonly repo: BriefRepository;
  private readonly intent: IntentService;
  private readonly blast: BlastService;
  private readonly documents: ProjectContextService;

  constructor(private container: Container) {
    this.repo = new BriefRepository(container.db);
    this.intent = new IntentService(container);
    this.blast = new BlastService(container);
    this.documents = new ProjectContextService(container);
  }

  async get(workspaceId: string, prId: string): Promise<PrBriefState> {
    const pull = await this.requirePull(workspaceId, prId);
    return toState(await this.repo.getBrief(pull.id), pull, null);
  }

  async generate(workspaceId: string, prId: string, log: PinoLike): Promise<PrBriefState> {
    // Before joining a running generation: another workspace must not get its result.
    const pull = await this.requirePull(workspaceId, prId);
    return inflight.run(pull.id, () => this.run(workspaceId, pull, log));
  }

  private async requirePull(workspaceId: string, prId: string): Promise<PullForBrief> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    return pull;
  }

  /** The whole answer is made here, so all joined requests get the same one. */
  private async run(workspaceId: string, pull: PullForBrief, log: PinoLike): Promise<PrBriefState> {
    const { brief, failure } = await this.makeAndLog(workspaceId, pull, log);
    // A commit may have arrived meanwhile.
    const now = await this.requirePull(workspaceId, pull.id);
    return toState(brief ?? (await this.repo.getBrief(pull.id)), now, failure);
  }

  private async makeAndLog(workspaceId: string, pull: PullForBrief, log: PinoLike): Promise<Outcome> {
    const startedAt = Date.now();
    const record: RunRecord = {
      prId: pull.id,
      result: 'failed',
      modelCalls: 0,
      provider: null,
      model: null,
      inputTokens: null,
      tokensIn: null,
      tokensOut: null,
      costUsd: null,
      reason: 'internal',
    };
    try {
      const outcome = await this.make(workspaceId, pull, record);
      record.result = outcome.brief ? 'brief' : 'failed';
      record.reason = outcome.failure;
      return outcome;
    } catch {
      // The text of an unexpected error can quote the facts, so it goes nowhere.
      return failed('internal');
    } finally {
      const level = record.result === 'brief' ? 'info' : 'warn';
      log[level]({ ...record, durationMs: Date.now() - startedAt }, 'PR brief generation ended');
    }
  }

  private async make(workspaceId: string, pull: PullForBrief, record: RunRecord): Promise<Outcome> {
    const files = await this.repo.listFiles(pull.id);
    if (files.length === 0) return failed('no_files');

    // The key comes first: without one nothing is asked of GitHub.
    const choice = await resolveFeatureModel(this.container, workspaceId, 'risk_brief');
    Object.assign(record, choice);
    let llm: LLMProvider;
    try {
      llm = await this.container.llm(choice.provider);
    } catch (err) {
      return failed(reasonOfError(err));
    }

    const { facts, missing } = await this.collect(workspaceId, pull, files);
    const system = await loadPromptTemplate(BRIEF_PROMPT_FILE);
    const input = buildBriefMessages(facts, system, this.container.tokenizer);
    record.inputTokens = input.inputTokens;

    let answer: BriefAnswer;
    try {
      record.modelCalls = 1;
      const result = await llm.completeStructured({
        model: choice.model,
        schema: BriefAnswer,
        schemaName: BRIEF_SCHEMA_NAME,
        messages: input.messages,
        ...BRIEF_LLM,
        sessionId: `${pull.repoFullName}#${pull.number}:brief`,
      });
      record.tokensIn = result.tokensIn;
      record.tokensOut = result.tokensOut;
      record.costUsd = result.costUsd;
      answer = result.data;
    } catch (err) {
      return failed(reasonOfError(err));
    }

    const checked = applyAnswer(answer, allowedFiles(files, facts.blast));
    if (!checked) return failed('invalid_answer');
    const brief: PrBrief = {
      commit: pull.headSha,
      indexed_sha: facts.blast.indexed_sha ?? null,
      ...checked,
      missing: [...missing, ...input.missing],
    };
    try {
      await this.repo.saveBrief(pull.id, brief);
    } catch {
      // Not thrown further: a database error can quote the brief.
      return failed('save_failed');
    }
    return { brief, failure: null };
  }

  private async collect(
    workspaceId: string,
    pull: PullForBrief,
    files: BriefFile[],
  ): Promise<Collected> {
    const [{ intent, current, issues }, blast, { docs, unread }] = await Promise.all([
      this.intent.factsForBrief(workspaceId, pull.id),
      this.blast.get(workspaceId, pull.id),
      this.documents.forEnabledAgents({ workspaceId, repoId: pull.repoId }),
    ]);
    const missing: BriefMissing[] = [];
    if (!intent) missing.push({ kind: 'no_intent' });
    else if (!current) missing.push({ kind: 'old_intent' });
    if (blast.degraded) {
      const reason = blast.reason ?? 'no_data';
      missing.push(
        reason === 'index_partial' ? { kind: 'partial_index' } : { kind: 'no_index', reason },
      );
    }
    for (const { ref, reason } of issues) if (reason) missing.push({ kind: 'issue', ref, reason });
    for (const { path, reason } of unread) missing.push({ kind: 'document', path, reason });
    const stored = uniqueFiles(files).length;
    if (stored < pull.filesCount) missing.push({ kind: 'files', stored, total: pull.filesCount });

    return {
      facts: {
        title: pull.title,
        body: pull.body ?? '',
        intent,
        blast,
        files,
        issues: issues.flatMap(({ ref, text }) => (text === null ? [] : [{ ref, text }])),
        documents: docs,
      },
      missing,
    };
  }
}

/** `pull` is as stored now; its head commit decides whether the brief is out of date. */
function toState(
  brief: PrBrief | null,
  pull: PullForBrief,
  failure: PrBriefFailure | null,
): PrBriefState {
  return { brief, outdated: brief !== null && brief.commit !== pull.headSha, failure };
}
