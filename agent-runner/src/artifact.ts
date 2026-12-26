import type { AgentManifest, GitHubReviewPayload, Verdict } from '@devdigest/shared';
import { CiResultArtifact } from '@devdigest/shared';
import { countBlockers, type ReviewOutcome } from '@devdigest/reviewer-core';
import { RunnerError } from './errors.js';
import type { PrContext } from './context.js';

const MAX_COUNT = 2 ** 31 - 1;
const MAX_TEXT = 200;

/** Verdict of the gate, never the model's own one. */
const VERDICTS: Record<GitHubReviewPayload['event'], Verdict> = {
  APPROVE: 'approve',
  COMMENT: 'comment',
  REQUEST_CHANGES: 'request_changes',
};

/**
 * Names come from the studio without the limits of the result. They are cut here,
 * because a finished review must not fail over the name of its agent.
 */
function text(value: string): string {
  const clean = value.replace(/[\p{Cc}\p{Cs}]+/gu, ' ').trim();
  // The cut may split a surrogate pair in two.
  return clean.slice(0, MAX_TEXT).replace(/\p{Cs}$/u, '') || 'unknown';
}

/** Token numbers come from OpenRouter, the duration from a clock that may be set back. */
function count(value: number): number {
  return Number.isNaN(value) ? 0 : Math.min(MAX_COUNT, Math.max(0, Math.round(value)));
}

/** `devdigest-result.json`: numbers and versions only, valid by the contract the studio reads. */
export function buildResultArtifact(input: {
  ctx: PrContext;
  manifest: AgentManifest;
  outcome: Pick<
    ReviewOutcome,
    'review' | 'grounding' | 'tokensIn' | 'tokensOut' | 'costUsd' | 'costEstimated'
  >;
  event: GitHubReviewPayload['event'];
  durationMs: number;
  runnerVersion: string;
}): CiResultArtifact {
  const { ctx, manifest, outcome } = input;
  const { findings } = outcome.review;
  const bySeverity = (severity: string) => findings.filter((f) => f.severity === severity).length;
  const cost = outcome.costUsd;
  const costUsd = cost != null && Number.isFinite(cost) && cost >= 0 ? cost : null;

  const candidate: CiResultArtifact = {
    repository_id: ctx.repositoryId,
    pr_number: ctx.prNumber,
    commit_sha: ctx.headSha,
    run_id: ctx.runId,
    run_attempt: ctx.runAttempt,
    agent_id: manifest.id,
    agent: text(manifest.name),
    agent_version: manifest.version,
    provider: manifest.provider,
    model: text(manifest.model),
    runner_version: input.runnerVersion,
    node_version: process.version,
    verdict: VERDICTS[input.event],
    findings_count: findings.length,
    critical: bySeverity('CRITICAL'),
    warning: bySeverity('WARNING'),
    suggestion: bySeverity('SUGGESTION'),
    blockers: countBlockers(findings, manifest.ci_fail_on),
    grounding: text(outcome.grounding),
    tokens_in: count(outcome.tokensIn),
    tokens_out: count(outcome.tokensOut),
    cost_usd: costUsd,
    cost_estimated: costUsd != null && outcome.costEstimated,
    duration_ms: count(input.durationMs),
  };
  const result = CiResultArtifact.safeParse(candidate);
  if (!result.success) {
    const fields = result.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new RunnerError(`Internal error: the result does not fit its contract (${fields})`);
  }
  return result.data;
}
