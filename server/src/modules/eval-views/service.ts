import type {
  EvalAgent,
  EvalAgentView,
  EvalCaseView,
  EvalComparison,
  EvalConfig,
  EvalDashboard,
  EvalEstimate,
  EvalRunDetail,
  EvalRunRecord,
} from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError, ValidationError } from '../../platform/errors.js';
import { resolvePeriod, type PeriodRequest } from '../agent-performance/performance.domain.js';
import { toPromptSkills } from '../agents/helpers.js';
import {
  caseResults,
  isChanged,
  passedCases,
  summarizeCase,
  toEvalCase,
} from './case-state.domain.js';
import { compareRuns, deltaOf, isSameConfig } from './compare.domain.js';
import { SPARKLINE_RUNS } from './constants.js';
import { EvalViewsRepository, type EvalViewsReader } from './repository.js';
import { alertOf, doneRuns, earlierComparable, trendOf } from './trend.domain.js';

type AgentNow = NonNullable<Awaited<ReturnType<EvalViewsReader['agent']>>>;

const NO_ESTIMATE: EvalEstimate = { avg_trial_cost_usd: null, estimated: false };

/** Views of saved eval runs and cases. Pure DB reads: no LLM, nothing is written. */
export class EvalViewsService {
  private repo: EvalViewsRepository;

  constructor(container: Container) {
    this.repo = new EvalViewsRepository(container.db);
  }

  /** @param limit number of runs in the common list */
  dashboard(workspaceId: string, limit: number): Promise<EvalDashboard> {
    return this.repo.read(workspaceId, async (reader) => {
      const agents = await reader.agents();
      const estimates = await reader.estimates();
      const newest = await reader.newestRunIdByAgent();
      const done = await reader.lastDoneRuns(SPARKLINE_RUNS);
      const listed = await reader.newestRunIds(limit + 1);

      const doneByAgent = new Map<string, typeof done>();
      for (const run of done) {
        const own = doneByAgent.get(run.agentId);
        if (own) own.push(run);
        else doneByAgent.set(run.agentId, [run]);
      }
      const ids = new Set([...newest.values(), ...listed]);
      for (const [latest] of doneByAgent.values()) ids.add(latest!.id);
      const records = new Map((await reader.runs([...ids])).map((r) => [r.id, r]));
      const recordOf = (id: string | undefined) => (id && records.get(id)) || null;

      return {
        agents: agents.map(({ agent, casesTotal }) => {
          const own = doneByAgent.get(agent.id) ?? [];
          return {
            agent,
            cases_total: casesTotal,
            estimate: estimates.get(agent.id) ?? NO_ESTIMATE,
            latest_done: recordOf(own[0]?.id),
            newest: recordOf(newest.get(agent.id)),
            recall: own.flatMap((r) => (r.recall === null ? [] : [r.recall])).reverse(),
          };
        }),
        runs: listed.slice(0, limit).map((id) => records.get(id)!),
        has_more: listed.length > limit,
      };
    });
  }

  /** @param request the period of the runs; without one, all runs */
  agentView(
    workspaceId: string,
    agentId: string,
    request: PeriodRequest,
  ): Promise<EvalAgentView> {
    const asked = request.period !== undefined || request.from !== undefined;
    const period = asked ? resolvePeriod(request, new Date()) : null;
    return this.repo.read(workspaceId, async (reader) => {
      const agent = await reader.agent(agentId);
      if (!agent) throw new NotFoundError('Agent not found');
      const cases = await reader.cases(agentId);
      const attempts = await reader.lastAttempts(agentId);
      const estimates = await reader.estimates(agentId);
      const all = await reader.runsOfAgent(agentId);

      const full = all.filter((r) => r.kind === 'full');
      const runs = period
        ? full.filter((r) => {
            const at = Date.parse(r.ran_at);
            return at >= period.start.getTime() && at < period.end.getTime();
          })
        : full;
      const latestDone = doneRuns(full)[0];
      const current = doneRuns(runs)[0] ?? null;
      // Looked up among all runs, also outside the period.
      const earlier = current && earlierComparable(current, full);
      const parts = await reader.savedParts(idsOf(latestDone, current, earlier));
      const withCases = (run: EvalRunRecord) => ({ run, cases: parts.get(run.id)!.cases });
      const summaries = cases.map((c) => summarizeCase(c, attempts.get(c.id)));

      return {
        agent: toEvalAgent(agent),
        period: period && { start: period.start.toISOString(), end: period.end.toISOString() },
        cases: summaries,
        cases_passed: passedCases(summaries),
        estimate: estimates.get(agent.id) ?? NO_ESTIMATE,
        running: all.find((r) => r.status === 'running') ?? null,
        has_runs: full.length > 0,
        runs,
        current,
        delta: current && earlier && deltaOf(current, earlier),
        trend: trendOf(runs),
        alert: current && earlier && alertOf(withCases(current), withCases(earlier)),
        config_changed:
          latestDone !== undefined &&
          !isSameConfig(parts.get(latestDone.id)!.config, configOf(agent)),
      };
    });
  }

  caseView(workspaceId: string, requestedId: string): Promise<EvalCaseView> {
    return this.repo.read(workspaceId, async (reader) => {
      const saved = await reader.case(requestedId);
      if (!saved) throw new NotFoundError('Eval case not found');
      // As saved: the id of the request can be in upper case.
      const { id } = saved;
      const evalCase = toEvalCase(saved);
      const attempt = (await reader.lastAttempts(saved.agentId, id)).get(id);
      const last = attempt?.complete ? await reader.caseSnapshot(attempt.runId, id) : undefined;
      if (!attempt || !last?.snapshot) return { case: evalCase, last_result: null };

      const trials = await reader.trials(attempt.runId, id);
      const [result] = caseResults([last.snapshot], last.trials, trials, new Set([id]));
      return {
        case: evalCase,
        last_result: {
          run_id: attempt.runId,
          ran_at: attempt.ranAt.toISOString(),
          changed: isChanged(evalCase, attempt),
          result: result!,
        },
      };
    });
  }

  /** A run of any kind and status. */
  runDetail(workspaceId: string, id: string): Promise<EvalRunDetail> {
    return this.repo.read(workspaceId, async (reader) => {
      const [run] = await reader.runs([id]);
      const saved = run && (await reader.snapshot(id));
      if (!saved) throw new NotFoundError('Eval run not found');
      const trials = await reader.trials(id);
      const existing = await reader.existingCases(saved.cases.map((c) => c.case_id));
      return {
        run,
        config: saved.config,
        cases: caseResults(saved.cases, run.trials, trials, existing),
      };
    });
  }

  compare(workspaceId: string, a: string, b: string): Promise<EvalComparison> {
    return this.repo.read(workspaceId, async (reader) => {
      const [one, other] = await reader.runs([a, b]);
      if (!one || !other) throw new NotFoundError('Eval run not found');
      if (one.agent_id !== other.agent_id) {
        throw new ValidationError('Only runs of one agent can be compared');
      }
      if (![one, other].every(isComparedRun)) {
        throw new ValidationError('Only done and partial runs of all cases can be compared');
      }
      const agent = await reader.agent(one.agent_id);
      if (!agent) throw new NotFoundError('Agent not found');
      const parts = await reader.savedParts([a, b]);
      const withParts = (run: EvalRunRecord) => ({ run, ...parts.get(run.id)! });
      return compareRuns(withParts(one), withParts(other), configOf(agent));
    });
  }
}

const isComparedRun = (run: EvalRunRecord) =>
  run.kind === 'full' && (run.status === 'done' || run.status === 'partial');

const idsOf = (...runs: (EvalRunRecord | null | undefined)[]) => [
  ...new Set(runs.flatMap((r) => (r ? [r.id] : []))),
];

function toEvalAgent({ id, name, provider, model, version, enabled }: AgentNow): EvalAgent {
  return { id, name, provider, model, version, enabled };
}

/** What a launch would save as the configuration now. */
function configOf(agent: AgentNow): EvalConfig {
  return {
    provider: agent.provider,
    model: agent.model,
    strategy: agent.strategy,
    system_prompt: agent.systemPrompt,
    skills: toPromptSkills(agent.linked),
  };
}
