import type {
  CiResultArtifact,
  CiRunReason,
  CiRunStatus,
  RunArtifact,
  RunTrace,
  WorkflowRun,
} from '@devdigest/shared';
import { MAX_RESULT_BYTES, WORKFLOW_PATH } from './constants.js';
import type { Installation } from './installation.domain.js';

/**
 * What a GitHub Actions run becomes in the studio (SPEC-09 AC-33..AC-37). Pure.
 * Whoever can change the workflow can write the result, so it is only believed
 * after it was compared with what GitHub itself says about the run.
 */

/** Null status = the run is saved, so it is not read again, but not listed (AC-36). */
export interface RunState {
  status: CiRunStatus | null;
  reason: CiRunReason | null;
}

const state = (status: RunState['status'], reason: RunState['reason'] = null): RunState => ({
  status,
  reason,
});

export const rejected = (reason: CiRunReason): RunState => state('rejected', reason);

const NOT_LISTED = new Set(['cancelled', 'skipped', 'neutral', 'stale', 'action_required']);

/** Whether the artifacts of the run can change its state. */
export function mayHaveResult(run: WorkflowRun): boolean {
  return run.status === 'completed' && !NOT_LISTED.has(run.conclusion ?? '');
}

/**
 * State of a run from GitHub's own data. `artifact` is the one of the current
 * attempt. Null = there is a result to download and check.
 */
export function statusOf(run: WorkflowRun, artifact?: RunArtifact): RunState | null {
  if (run.status !== 'completed') return state('running');
  if (!mayHaveResult(run)) return state(null);
  if (artifact && !artifact.expired) {
    return artifact.size > MAX_RESULT_BYTES ? rejected('invalid') : null;
  }
  if (run.conclusion === 'success') return state(null);
  return state('failed', artifact ? 'expired' : null);
}

export type Acceptance =
  | { ok: true; result: CiResultArtifact; installation: Installation }
  | { ok: false; reason: CiRunReason };

/**
 * The checks of AC-33 in their order; the first failed one is the reason.
 * `result` is null when it is not valid by the schema, `pull` when there is no such PR.
 */
export function acceptResult(
  result: CiResultArtifact | null,
  run: WorkflowRun,
  pull: { base_repo_id: number; head_ref: string } | null,
  installations: readonly Installation[],
): Acceptance {
  const fail = (reason: CiRunReason): Acceptance => ({ ok: false, reason });
  if (!result) return fail('invalid');

  const inRepository = installations.filter((i) => i.githubRepoId === result.repository_id);
  if (result.repository_id !== run.repository_id || inRepository.length === 0) {
    return fail('repository');
  }
  if (result.commit_sha !== run.head_sha) return fail('commit');
  if (result.run_id !== run.id || result.run_attempt !== run.attempt) return fail('run');
  if (
    run.path !== WORKFLOW_PATH ||
    run.event !== 'pull_request' ||
    run.head_repository_id !== run.repository_id
  ) {
    return fail('workflow');
  }
  if (pull?.base_repo_id !== run.repository_id || pull.head_ref !== run.head_branch) {
    return fail('pull_request');
  }
  const installation = inRepository.find((i) => i.agentId === result.agent_id);
  return installation ? { ok: true, result, installation } : fail('agent');
}

/** The agent of a run without an accepted result is known only when there is one candidate. */
export function onlyInstallation(
  run: WorkflowRun,
  installations: readonly Installation[],
): Installation | null {
  const candidates = installations.filter((i) => i.githubRepoId === run.repository_id);
  return candidates.length === 1 ? candidates[0]! : null;
}

/** Made from the repository name and the number, never taken from a result. */
export const runUrl = (repo: string, runId: number): string =>
  `https://github.com/${repo}/actions/runs/${runId}`;

/** The trace of a CI run has the values of the result and no prompt: it stayed in the job. */
export function buildTrace(result: CiResultArtifact, url: string): RunTrace {
  const log = [
    `GitHub job: ${url}`,
    `Repository id ${result.repository_id}, PR #${result.pr_number}, commit ${result.commit_sha}`,
    `Workflow run ${result.run_id}, attempt ${result.run_attempt}`,
    `Agent ${result.agent} (${result.agent_id}), version ${result.agent_version}`,
    `Runner ${result.runner_version}, Node ${result.node_version}`,
    `Verdict ${result.verdict}: ${result.critical} critical, ${result.warning} warning, ` +
      `${result.suggestion} suggestion, ${result.blockers} at or above Fail CI on`,
  ];
  return {
    config: {
      agent: result.agent,
      version: String(result.agent_version),
      provider: result.provider,
      model: result.model,
      pr: result.pr_number,
      source: 'ci',
    },
    stats: {
      duration_ms: result.duration_ms,
      tokens_in: result.tokens_in,
      tokens_out: result.tokens_out,
      cost_usd: result.cost_usd,
      cost_estimated: result.cost_estimated,
      findings: result.findings_count,
      grounding: result.grounding,
    },
    prompt_assembly: { system: '', user: '' },
    tool_calls: [],
    raw_output: '',
    memory_pulled: [],
    specs_read: [],
    log: log.map((msg) => ({ t: '00.00', kind: 'info', msg })),
  };
}

/** Error text of a GitHub call for the user. Plain text. */
export function githubReason(err: unknown): string {
  const { status, message } = err as { status?: unknown; message?: string };
  const text = message || 'no answer';
  return typeof status === 'number' ? `GitHub answered ${status}: ${text}` : text;
}
