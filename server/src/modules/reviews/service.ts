import type { Container } from '../../platform/container.js';
import type {
  FindingActionKind,
  ReviewRunTarget,
  RunEventKind,
  RunRequest,
  RunTrace,
} from '@devdigest/shared';
import { AppError, NotFoundError } from '../../platform/errors.js';
import type { AgentRow } from '../../db/rows.js';
import { ReviewRepository } from './repository.js';
import { AgentsService } from '../agents/service.js';
import { IntentService } from '../intent/service.js';
import { ProjectContextService } from '../project-context/service.js';
import { type ReviewDto, type ReviewDtoFinding } from './helpers.js';
import { ReviewRunExecutor, type Logger } from './run-executor.js';
import { actOnFinding as actOnFindingImpl } from './findings.js';
import { requestedAgentIds, reviewToDto } from './helpers.js';

// Re-export DTO types + converters for backward-compatible imports from
// './service.js' (these previously lived here; logic now in ./helpers.ts).
export { findingRowToDto, reviewToDto } from './helpers.js';
export type { ReviewDto, ReviewDtoFinding } from './helpers.js';

/**
 * Review service (the core). Orchestrates:
 *   diff → assemblePrompt(system + repo-map + diff)
 *        → llm.completeStructured({ schema: Review }) (single-pass)
 *        → groundFindings(...) (citation gate — drops findings off the diff)
 *        → persist reviews + kept findings (+ grounding summary)
 *   while streaming RunEvents over container.runBus, and on completion writing
 *   the whole log as ONE RunTrace doc + an agent_runs row.
 *
 * Also: the finding accept/dismiss actions. The bulky run execution lives in
 * run-executor; this class keeps the public method surface.
 */
export class ReviewService {
  private repo: ReviewRepository;
  private agents: Container['agentsRepo'];
  private executor: ReviewRunExecutor;

  constructor(private container: Container) {
    this.repo = new ReviewRepository(container.db);
    this.agents = container.agentsRepo;
    this.executor = new ReviewRunExecutor(
      container,
      this.repo,
      this.agents,
      new AgentsService(container),
      new IntentService(container),
      new ProjectContextService(container),
    );
  }

  // ===========================================================================
  // Run a review for one, several or all enabled agents on a PR.
  // ===========================================================================

  /**
   * Resolve which agents to run: the chosen ones (also disabled), a single agent,
   * or all enabled ones. Rejects a wrong request before anything is created.
   */
  async resolveTargets(workspaceId: string, request: RunRequest): Promise<AgentRow[]> {
    const agentIds = requestedAgentIds(request);
    if (agentIds) return Promise.all(agentIds.map((id) => this.requireAgent(workspaceId, id)));
    if (request.all) return this.agents.listEnabled(workspaceId);
    if (request.agentId) return [await this.requireAgent(workspaceId, request.agentId)];
    throw new AppError('invalid_run_request', 'Provide agentId, agentIds or all:true', 400);
  }

  private async requireAgent(workspaceId: string, agentId: string): Promise<AgentRow> {
    const agent = await this.agents.getById(workspaceId, agentId);
    if (!agent) throw new NotFoundError('Agent not found');
    return agent;
  }

  /** Delete a whole review run (one agent's pass) + its findings (cascade). */
  async deleteReview(workspaceId: string, reviewId: string): Promise<boolean> {
    return this.repo.deleteReview(workspaceId, reviewId);
  }

  /** In-flight runs for a PR (server-side source of truth, survives reload). */
  async activeRuns(workspaceId: string, prId: string) {
    return this.repo.activeRunsForPull(workspaceId, prId);
  }

  /** All runs for a PR (any status), newest first — the run history (incl. failures). */
  async listRuns(workspaceId: string, prId: string) {
    return this.repo.listRunsForPull(workspaceId, prId);
  }

  /** Delete one run from the history (+ its trace). */
  async deleteRun(workspaceId: string, runId: string): Promise<boolean> {
    return this.repo.deleteAgentRun(workspaceId, runId);
  }

  /**
   * Cancel an in-flight run. Signals a live runner to stop at its next
   * checkpoint AND marks the DB row cancelled + completes the bus immediately —
   * so cancel also works for ORPHANED runs (whose background process died on a
   * server restart) where signalling alone would do nothing.
   */
  async cancelRun(workspaceId: string, runId: string): Promise<void> {
    // Workspace check first: never signal/complete another workspace's run.
    const status = await this.repo.getRunStatus(workspaceId, runId);
    if (status === undefined) throw new NotFoundError('Run not found');
    const bus = this.container.runBus;
    this.publish(runId, 'info', 'Cancellation requested — stopping…');
    bus.cancel(runId);
    await this.repo.cancelRunIfRunning(workspaceId, runId);
    if (bus.isActive(runId)) {
      // Live executor: it stops at its next checkpoint, persists the trace from
      // the full buffer and calls complete() itself (which starts eviction).
      // Only end the SSE streams now so the UI reacts immediately.
      bus.signalDone(runId);
    } else {
      // Orphaned run (no executor in this process): finish it here.
      bus.complete(runId);
    }
  }

  /**
   * Decide how the SSE route serves a run: 'live' (replay buffer + follow) or
   * 'ended' (nothing to stream: the run is no longer running and its in-memory
   * buffer is gone, e.g. evicted after completion or lost on restart).
   * Throws NotFoundError when the run isn't in the workspace.
   */
  async runStreamState(workspaceId: string, runId: string): Promise<'live' | 'ended'> {
    const status = await this.repo.getRunStatus(workspaceId, runId);
    if (status === undefined) throw new NotFoundError('Run not found');
    if (status !== 'running' && !this.container.runBus.hasBuffer(runId)) return 'ended';
    return 'live';
  }

  /** Reap runs left 'running' by a previous (now-dead) process. Called on boot. */
  async reapStaleRuns(): Promise<number> {
    return this.repo.reapStaleRunningRuns();
  }

  /**
   * Run a review for each target agent. Each agent gets its own runId
   * (= agent_runs.id) created up-front so the SSE route can be subscribed
   * before/while the run progresses. A partial failure in one agent does not
   * abort the others. With `asMultiAgentRun` the runs get a common parent, whose
   * id is in the answer; otherwise the answer has no such field.
   */
  async runReview(
    workspaceId: string,
    prId: string,
    targets: AgentRow[],
    logger?: Logger,
    opts: { asMultiAgentRun?: boolean } = {},
  ): Promise<{ runs: ReviewRunTarget[]; reviews: ReviewDto[]; multi_agent_run_id?: string }> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const repo = await this.repo.getRepo(workspaceId, pull.repoId);
    if (!repo) throw new NotFoundError('Repo not found');

    // Create the agent_run rows up front so a runId is available IMMEDIATELY —
    // the client persists these in global state and subscribes to the SSE
    // stream. The actual (slow) review runs in the background below.
    const jobs: { agent: AgentRow; runId: string }[] = [];
    let multiAgentRunId: string | undefined;
    if (opts.asMultiAgentRun) {
      const created = await this.repo.createMultiAgentRun({ workspaceId, prId, agents: targets });
      multiAgentRunId = created.id;
      targets.forEach((agent, i) => jobs.push({ agent, runId: created.runIds[i]! }));
      for (const { runId } of jobs) this.container.runBus.begin(runId);
    } else {
      for (const agent of targets) {
        const runId = await this.repo.createAgentRun({
          workspaceId,
          agentId: agent.id,
          prId,
          provider: agent.provider,
          model: agent.model,
        });
        jobs.push({ agent, runId });
        this.container.runBus.begin(runId);
      }
    }
    const runs = jobs.map(({ agent, runId }) => ({
      run_id: runId,
      agent_id: agent.id,
      agent_name: agent.name,
    }));

    // Fire-and-forget: the HTTP response returns now with the runIds; reviews
    // are persisted as each agent finishes and the client refetches on SSE done.
    void this.executor
      .executeRuns(workspaceId, pull, repo, jobs, logger, multiAgentRunId)
      .catch((err) => {
        logger?.error({ prId, err: (err as Error).message }, 'review: background execution crashed');
      })
      .finally(() => {
        // Safety net: a crash must not leave a run 'active' forever (its bus
        // state would never be evicted and cancel would never finish it).
        for (const { runId } of jobs) {
          if (this.container.runBus.isActive(runId)) this.container.runBus.complete(runId);
        }
      });

    return {
      runs,
      reviews: [],
      ...(multiAgentRunId ? { multi_agent_run_id: multiAgentRunId } : {}),
    };
  }

  private publish(runId: string, kind: RunEventKind, msg: string, data?: unknown) {
    return this.container.runBus.publish(runId, kind, msg, data);
  }

  // ===========================================================================
  // Finding actions
  // ===========================================================================

  async actOnFinding(
    workspaceId: string,
    findingId: string,
    action: FindingActionKind,
  ): Promise<{ finding: ReviewDtoFinding }> {
    return actOnFindingImpl(this.repo, workspaceId, findingId, action);
  }

  // ===========================================================================
  // Reads
  // ===========================================================================

  async reviewsForPull(workspaceId: string, prId: string): Promise<ReviewDto[]> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const rows = await this.repo.reviewsForPull(prId);
    const names = new Map<string, string>();
    for (const { review } of rows) {
      if (review.agentId && !names.has(review.agentId)) {
        const a = await this.agents.getById(workspaceId, review.agentId);
        if (a) names.set(review.agentId, a.name);
      }
    }
    return rows.map(({ review, findings }) =>
      reviewToDto(review, findings, review.agentId ? names.get(review.agentId) : null),
    );
  }

  async getRunTrace(workspaceId: string, runId: string): Promise<RunTrace | undefined> {
    return this.repo.getRunTrace(workspaceId, runId);
  }
}
