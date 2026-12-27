import PQueue from 'p-queue';
import {
  EVAL_ERROR_CODES,
  type Agent,
  type EvalCase,
  type EvalCaseSnapshot,
  type EvalConfig,
  type EvalLaunchRefusal,
  type EvalRunRefusedDetails,
  type EvalRunsStarted,
  type LLMProvider,
} from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { AppError, ConfigError, NotFoundError } from '../../platform/errors.js';
import { toPromptSkills } from '../agents/helpers.js';
import { AgentsService } from '../agents/service.js';
import type { Logger } from '../reviews/run-executor.js';
import { SCORING_VERSION } from './constants.js';
import { contentKeyOf, datasetKeyOf } from './content.domain.js';
import { EvalCasesRepository } from './repository/cases.repo.js';
import { isUniqueViolation, withoutValues } from './repository/db-error.js';
import { EvalRunsRepository, type LaunchTransaction } from './repository/runs.repo.js';
import { EvalRunExecutor, type EvalLaunch } from './run-executor.js';

/** All cases of the agent with 1, 3 or 5 trials each, or one case with 1 trial. */
export type LaunchTarget = { trials: number } | { caseId: string };

const REFUSALS: Record<EvalLaunchRefusal, string> = {
  no_cases: 'The agent has no eval cases',
  run_in_progress: 'The agent already has an eval run in progress',
  no_api_key: "The agent's provider has no API key",
};

class LaunchRefused extends AppError {
  constructor(readonly reason: EvalLaunchRefusal) {
    super(EVAL_ERROR_CODES.run_refused, REFUSALS[reason], 409, {
      reason,
    } satisfies EvalRunRefusedDetails);
  }
}

/** Launch and lifecycle of eval runs (SPEC-11). Exists once per app. */
export class EvalRunsService {
  private repo: EvalRunsRepository;
  private cases: EvalCasesRepository;
  private agents: AgentsService;
  private executor: EvalRunExecutor;
  /**
   * One launch after another: a launch that read the runs before an earlier one was saved
   * would give two different case sets the same dataset version. Assumes one API process
   * per database, like the recovery of agent runs.
   */
  private launches = new PQueue({ concurrency: 1 });
  private recovered = false;

  constructor(
    private container: Container,
    private logger?: Logger,
  ) {
    this.repo = new EvalRunsRepository(container.db);
    this.cases = new EvalCasesRepository(container.db);
    this.agents = new AgentsService(container);
    this.executor = new EvalRunExecutor(this.repo, logger);
  }

  /** Save a run with its snapshot and start it in the background. */
  async launch(
    workspaceId: string,
    agentId: string,
    target: LaunchTarget,
  ): Promise<{ runId: string }> {
    const runId = await this.launches.add(async () => {
      // Again, in case it failed when the server started. No run of this process exists yet.
      if (!this.recovered) await this.reapStaleRuns();
      this.recovered = true;
      const launch = await this.save(workspaceId, agentId, target);
      void this.executor.execute(launch);
      return launch.runId;
    });
    return { runId: runId! };
  }

  async launchCase(workspaceId: string, caseId: string): Promise<{ runId: string }> {
    const evalCase = await this.cases.get(workspaceId, caseId);
    if (!evalCase) throw new NotFoundError('Eval case not found');
    return this.launch(workspaceId, evalCase.agent_id, { caseId });
  }

  /**
   * Launch every enabled agent. A refused one is named, and no agent stops the others: the
   * caller must learn about each paid run that has started.
   */
  async launchAll(workspaceId: string, trials: number): Promise<EvalRunsStarted> {
    const answer: EvalRunsStarted = { started: [], skipped: [] };
    let failure: Error | undefined;
    for (const { id, name, enabled } of await this.agents.list(workspaceId)) {
      if (!enabled) continue;
      const agent = { id, name };
      try {
        const { runId } = await this.launch(workspaceId, id, { trials });
        answer.started.push({ agent, run_id: runId });
      } catch (err) {
        if (err instanceof LaunchRefused) {
          answer.skipped.push({ agent, reason: err.reason });
        } else if (!(err instanceof NotFoundError)) {
          // Not found = deleted since the list was read, so there is nothing to run.
          failure = withoutValues(err);
          this.logger?.error({ agentId: id, err: failure.message }, 'eval run: launch failed');
        }
      }
    }
    if (failure && answer.started.length === 0) throw failure;
    return answer;
  }

  /** Also ends a run that no executor owns. A run that has ended stays as it is. */
  async cancel(workspaceId: string, runId: string): Promise<void> {
    const run = await this.repo.get(workspaceId, runId);
    if (!run) throw new NotFoundError('Eval run not found');
    // First, so that no model call starts while the status is being saved.
    // The id as saved: the one of the request can be in upper case.
    this.executor.cancel(run.id);
    await this.repo.cancel(workspaceId, run.id);
  }

  /** Give the agent the prompt and the model of a run, as a new version (AC-65). */
  async makeCurrent(workspaceId: string, runId: string): Promise<Agent> {
    const run = await this.repo.get(workspaceId, runId);
    if (!run) throw new NotFoundError('Eval run not found');
    const { provider, model, strategy, system_prompt } = run.config;
    const agent = await this.agents
      .update(workspaceId, run.agentId, { provider, model, strategy, system_prompt })
      .catch((err: unknown) => {
        throw withoutValues(err);
      });
    if (!agent) throw new NotFoundError('Agent not found');
    return agent;
  }

  /** End the runs that a previous process left running. Only while this one has none. */
  async reapStaleRuns(): Promise<number> {
    return this.repo.failAllRunning('server_restarted');
  }

  private async save(
    workspaceId: string,
    agentId: string,
    target: LaunchTarget,
  ): Promise<EvalLaunch> {
    try {
      return await this.repo.launch(workspaceId, agentId, (tx) => this.snapshot(tx, target));
    } catch (err) {
      if (isUniqueViolation(err, 'eval_runs_agent_running_uq')) {
        throw new LaunchRefused('run_in_progress');
      }
      throw withoutValues(err);
    }
  }

  /** Everything that the run needs, read at one moment and saved before the first model call. */
  private async snapshot(tx: LaunchTransaction, target: LaunchTarget): Promise<EvalLaunch> {
    const agent = await tx.agent();
    if (!agent) throw new NotFoundError('Agent not found');
    // For the provider just read, so the saved one is the one that is called.
    const llm = await this.providerWithKey(agent.provider);
    const skills = toPromptSkills(await tx.linkedSkills());
    const single = 'caseId' in target;
    const cases = await tx.cases(single ? target.caseId : undefined);

    if (cases.length === 0) {
      if (single) throw new NotFoundError('Eval case not found');
      throw new LaunchRefused('no_cases');
    }
    if (await tx.hasRunInProgress()) throw new LaunchRefused('run_in_progress');
    if (!llm) throw new LaunchRefused('no_api_key');

    const config: EvalConfig = {
      provider: agent.provider,
      model: agent.model,
      strategy: agent.strategy,
      system_prompt: agent.systemPrompt,
      skills,
    };
    const snapshots = cases.map(toSnapshot);
    const trials = single ? 1 : target.trials;
    const runId = await tx.insertRun({
      kind: single ? 'case' : 'full',
      agentVersion: agent.version,
      config,
      cases: snapshots,
      ...(single ? {} : await datasetOf(tx, snapshots)),
      trials,
      scoringVersion: SCORING_VERSION,
    });
    return { runId, config, cases: snapshots, trials, llm };
  }

  /** Reads the key and builds a client; calls nothing. Null without a key. */
  private async providerWithKey(provider: EvalConfig['provider']): Promise<LLMProvider | null> {
    try {
      return await this.container.llm(provider);
    } catch (err) {
      if (err instanceof ConfigError) return null;
      throw err;
    }
  }
}

function toSnapshot(evalCase: EvalCase): EvalCaseSnapshot {
  const { id, name, input_diff, input_meta, expected_output } = evalCase;
  const content = { input_diff, input_meta, expected_output };
  return { case_id: id, content_key: contentKeyOf(content), name, ...content };
}

/** The number that this case set already has, or the next one (AC-28). */
async function datasetOf(tx: LaunchTransaction, cases: EvalCaseSnapshot[]) {
  const datasetKey = datasetKeyOf(cases.map((c) => c.content_key));
  const { same, highest } = await tx.datasetVersions(datasetKey);
  return { datasetKey, datasetVersion: same ?? (highest ?? 0) + 1 };
}
