import type { OnboardingReason, OnboardingState } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { AppError, NotFoundError } from '../../platform/errors.js';
import { loadPromptTemplate } from '../../platform/prompts.js';
import type { PinoLike } from '../../platform/run-logger.js';
import { SingleFlight } from '../../platform/single-flight.js';
import { readCloneHead } from '../repo-intel/service.js';
import { resolveFeatureModel } from '../settings/feature-models.js';
import {
  applyAnswer,
  buildTourMessage,
  reasonOfError,
  TourAnswer,
  type TourFacts,
  type UnsavedTour,
} from './answer.domain.js';
import { existsIn, readCloneFacts, type CloneFacts } from './clone-facts.js';
import {
  READING_PATH_LIMIT,
  TASK_SEARCH_LIMIT,
  TOUR_LLM,
  TOUR_PROMPT_FILE,
  TOUR_SCHEMA_NAME,
} from './constants.js';
import { OnboardingRepository, type RepoForOnboarding } from './repository.js';
import {
  entryPoints,
  indexProblem,
  indexSummary,
  isOutdated,
  missingSections,
  pickCriticalPaths,
  pickFirstTasks,
  pickReadingPath,
  runCommands,
} from './tour.domain.js';

/**
 * Onboarding tour (SPEC-02): code picks every file and command, one model call
 * explains them.
 *   generate: no clone or source files → refused, nothing saved;
 *             index not usable → skeleton from the clone, no model call;
 *             otherwise facts → one call → full tour, or a skeleton if it failed.
 * A saved full tour is never replaced by a skeleton: the reason becomes `failure`.
 */

type Unavailable = NonNullable<OnboardingState['unavailable']>;

/** Process-wide, like the index queue: a second tab must see the running generation. */
const inflight = new SingleFlight<string, void>();
/** Why the last attempt left the saved tour alone, until the next one or a restart. */
const failures = new Map<string, OnboardingReason>();

/** The fields of the one log record per generation; no text of files or of the answer. */
interface RunRecord {
  repoId: string;
  result: 'tour' | 'skeleton' | 'kept' | 'refused' | 'error';
  modelCalls: 0 | 1;
  model: string | null;
  tokensIn: number | null;
  tokensOut: number | null;
  costUsd: number | null;
  reason: string | null;
}

export class OnboardingService {
  private repo: OnboardingRepository;

  constructor(private container: Container) {
    this.repo = new OnboardingRepository(container.db);
  }

  async get(workspaceId: string, repoId: string): Promise<OnboardingState> {
    return this.stateOf(await this.requireRepo(workspaceId, repoId));
  }

  async generate(workspaceId: string, repoId: string, log: PinoLike): Promise<OnboardingState> {
    // Before joining a running generation: another workspace must not get its result.
    const repo = await this.requireRepo(workspaceId, repoId);
    await inflight.run(repo.id, () => this.run(workspaceId, repo, log));
    return this.stateOf(repo);
  }

  private async requireRepo(workspaceId: string, repoId: string): Promise<RepoForOnboarding> {
    const repo = await this.repo.getRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repo not found');
    return repo;
  }

  private async stateOf(repo: RepoForOnboarding): Promise<OnboardingState> {
    // Read first: a generation that ends meanwhile must not leave an old tour as final.
    const generating = inflight.has(repo.id);
    const tour = await this.repo.getTour(repo.id);
    if (!tour) {
      const unavailable = await this.unavailable(repo);
      return { tour, unavailable, generating, outdated: false, failure: null };
    }
    const index = await this.container.repoIntel.getIndexState(repo.id);
    const usable = !indexProblem(this.container.config.repoIntelEnabled, index);
    return {
      tour,
      unavailable: null,
      generating,
      outdated: isOutdated({ usable, indexCommit: index.lastIndexedSha, tourCommit: tour.commit }),
      failure: failures.get(repo.id) ?? null,
    };
  }

  private async unavailable(repo: RepoForOnboarding): Promise<Unavailable | null> {
    if (!repo.clonePath || (await readCloneHead(repo.clonePath)) === null) return 'no_clone';
    const sources = await this.container.repoIntel.getSourceFileStats(repo.id);
    return !sources?.totalCandidates ? 'no_source_files' : null;
  }

  private async run(workspaceId: string, repo: RepoForOnboarding, log: PinoLike): Promise<void> {
    const startedAt = Date.now();
    failures.delete(repo.id);
    const record: RunRecord = {
      repoId: repo.id,
      result: 'error',
      modelCalls: 0,
      model: null,
      tokensIn: null,
      tokensOut: null,
      costUsd: null,
      reason: null,
    };
    try {
      const unavailable = await this.unavailable(repo);
      if (unavailable) {
        failures.set(repo.id, unavailable);
        Object.assign(record, { result: 'refused', reason: unavailable });
        return;
      }
      const tour = await this.makeTour(workspaceId, repo, record);
      record.reason = tour.reason;
      if (tour.reason && (await this.repo.getTour(repo.id))?.reason === null) {
        failures.set(repo.id, tour.reason);
        record.result = 'kept';
        return;
      }
      await this.repo.saveTour(repo.id, tour);
      record.result = tour.reason ? 'skeleton' : 'tour';
    } catch (err) {
      // A database error can quote the whole tour, so only its kind goes on.
      record.result = 'error';
      record.reason = err instanceof Error ? err.name : 'unknown';
      throw new AppError('onboarding_failed', 'The onboarding tour could not be generated', 500);
    } finally {
      const level = record.result === 'tour' ? 'info' : 'warn';
      log[level]({ ...record, durationMs: Date.now() - startedAt }, 'onboarding generation ended');
    }
  }

  private async makeTour(
    workspaceId: string,
    repo: RepoForOnboarding,
    record: RunRecord,
  ): Promise<UnsavedTour> {
    const root = repo.clonePath!;
    const problem = await this.indexProblem(repo.id);
    if (problem) return skeletonWithoutIndex(await readCloneFacts(root), problem);

    // One place in the index queue, so that no index run mixes two commits in here.
    const collected = await this.container.repoIntel.readStable(repo.id, () =>
      this.collect(repo.id, root),
    );
    if (!collected.facts) return collected.tour;
    return this.explain(workspaceId, repo, collected.tour, collected.facts, record);
  }

  private async indexProblem(repoId: string): Promise<OnboardingReason | null> {
    const state = await this.container.repoIntel.getIndexState(repoId);
    return indexProblem(this.container.config.repoIntelEnabled, state);
  }

  /** The tour without model text, and what the model gets to read. */
  private async collect(
    repoId: string,
    root: string,
  ): Promise<{ tour: UnsavedTour; facts: TourFacts | null }> {
    const { repoIntel } = this.container;
    const clone = await readCloneFacts(root);
    const problem = await this.indexProblem(repoId); // it could change while waiting
    if (problem) return { tour: skeletonWithoutIndex(clone, problem), facts: null };

    const [state, walk, index, chains, map] = await Promise.all([
      repoIntel.getIndexState(repoId),
      repoIntel.getSourceFileStats(repoId),
      repoIntel.getRepoFacts(repoId),
      repoIntel.getCriticalPaths(repoId),
      repoIntel.getRepoMap(repoId),
    ]);
    const exists = existsIn(root);
    const candidates = await pickReadingPath(index.files, exists, TASK_SEARCH_LIMIT);
    const criticalPaths = await pickCriticalPaths({ ...index, chains, exists });
    const described = [...new Set([...candidates, ...criticalPaths.map((f) => f.path)])];
    const [symbols, comments] = await Promise.all([
      repoIntel.getSymbolsInFiles(repoId, described),
      repoIntel.getComments(repoId, candidates),
    ]);
    const firstTasks = pickFirstTasks({
      candidates,
      comments,
      symbols,
      imports: index.imports,
      graphAvailable: index.available.graph,
    });
    const readingPath = candidates.slice(0, READING_PATH_LIMIT);
    const withoutText = (files: typeof firstTasks) => files.map((f) => ({ ...f, text: null }));

    return {
      tour: {
        reason: null,
        commit: state.lastIndexedSha || null,
        index: indexSummary({
          files: index.files.length,
          sourceFiles: walk?.totalCandidates ?? 0,
          bounded: walk?.bounded ?? 0,
          tooLarge: walk?.skippedTooLarge ?? 0,
          partial: state.status === 'partial',
        }),
        overview: {
          text: null,
          diagram: null,
          dependencies: clone.dependencies,
          folders: clone.folders,
          routes: index.available.facts
            ? [...entryPoints(index.facts).values()].reduce((n, e) => n + e.routes.length, 0)
            : null,
        },
        critical_paths: withoutText(criticalPaths),
        commands: runCommands(clone),
        reading_path: readingPath.map((path) => ({ path, text: null, fact: null })),
        first_tasks: withoutText(firstTasks),
        missing: missingSections(index),
      },
      facts: { ...clone, criticalPaths, readingPath, firstTasks, symbols, repoMap: map.text },
    };
  }

  /** The one model call. Any failure of it leaves the skeleton, with the reason. */
  private async explain(
    workspaceId: string,
    repo: RepoForOnboarding,
    tour: UnsavedTour,
    facts: TourFacts,
    record: RunRecord,
  ): Promise<UnsavedTour> {
    const choice = await resolveFeatureModel(this.container, workspaceId, 'onboarding');
    record.model = choice.model;
    const system = await loadPromptTemplate(TOUR_PROMPT_FILE);
    const user = buildTourMessage(facts, system.length);
    try {
      const llm = await this.container.llm(choice.provider);
      record.modelCalls = 1;
      const result = await llm.completeStructured({
        model: choice.model,
        schema: TourAnswer,
        schemaName: TOUR_SCHEMA_NAME,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        ...TOUR_LLM,
        sessionId: `${repo.fullName}:onboarding`,
      });
      record.tokensIn = result.tokensIn;
      record.tokensOut = result.tokensOut;
      record.costUsd = result.costUsd;
      return applyAnswer(tour, result.data) ?? { ...tour, reason: 'invalid_answer' };
    } catch (err) {
      return { ...tour, reason: reasonOfError(err) };
    }
  }
}

/** Facts of the clone only: without an index nothing is known about its files. */
function skeletonWithoutIndex(clone: CloneFacts, reason: OnboardingReason): UnsavedTour {
  return {
    reason,
    commit: null,
    index: null,
    overview: {
      text: null,
      diagram: null,
      dependencies: clone.dependencies,
      folders: clone.folders,
      routes: null,
    },
    critical_paths: [],
    commands: runCommands(clone),
    reading_path: [],
    first_tasks: [],
    missing: missingSections(null),
  };
}
