import type { Octokit } from 'octokit';
import { ArtifactTooLargeError } from '@devdigest/shared';
import type { RepoRef, RunArtifact, WorkflowRun } from '@devdigest/shared';

/**
 * GitHub reads for Export to CI, as functions over Octokit. The caller sets the
 * deadline; every request gets its `signal`.
 */

type Rest = Pick<Octokit, 'rest'>;

const PAGE = 100;

const isNotFound = (err: unknown) => (err as { status?: number })?.status === 404;
const target = (repo: RepoRef) => ({ owner: repo.owner, repo: repo.name });

export async function getRepository(
  { rest }: Rest,
  repo: RepoRef,
  signal: AbortSignal,
): Promise<{ id: number; default_branch: string }> {
  const { data } = await rest.repos.get({ ...target(repo), request: { signal } });
  return { id: data.id, default_branch: data.default_branch };
}

/** Throws when GitHub does not answer; GitHub never returns the value of a secret. */
export async function actionsSecretStatus(
  { rest }: Rest,
  repo: RepoRef,
  name: string,
  signal: AbortSignal,
): Promise<'ready' | 'not_set'> {
  const request = { signal, retries: 0 };
  try {
    await rest.actions.getRepoSecret({ ...target(repo), secret_name: name, request });
    return 'ready';
  } catch (err) {
    if (!isNotFound(err)) throw err;
  }
  // Also a 404 when the token cannot see the repository; then this request fails too.
  for (let page = 1; ; page++) {
    const { data } = await rest.actions.listRepoOrganizationSecrets({
      ...target(repo),
      per_page: PAGE,
      page,
      request,
    });
    if (data.secrets.some((s) => s.name === name)) return 'ready';
    if (data.secrets.length < PAGE) return 'not_set';
  }
}

export async function listWorkflowRuns(
  { rest }: Rest,
  repo: RepoRef,
  opts: { workflow: string; createdAfter: Date; limit: number },
  signal: AbortSignal,
): Promise<WorkflowRun[]> {
  try {
    const { data } = await rest.actions.listWorkflowRuns({
      ...target(repo),
      workflow_id: opts.workflow,
      created: `>=${opts.createdAfter.toISOString()}`,
      per_page: opts.limit,
      request: { signal },
    });
    return data.workflow_runs.map((run) => {
      // GitHub also lists pull requests of other repositories with the same head.
      const own = (run.pull_requests ?? []).filter((p) => p.base.repo.id === run.repository.id);
      return {
        id: run.id,
        attempt: run.run_attempt ?? 1,
        status: run.status,
        conclusion: run.conclusion,
        event: run.event,
        path: run.path,
        head_sha: run.head_sha,
        head_branch: run.head_branch,
        repository_id: run.repository.id,
        head_repository_id: run.head_repository?.id ?? null,
        pr_number: own.length === 1 ? own[0]!.number : null,
        started_at: run.run_started_at ?? run.created_at,
      };
    });
  } catch (err) {
    if (isNotFound(err)) return []; // the workflow is not on the default branch yet
    throw err;
  }
}

export async function listRunArtifacts(
  { rest }: Rest,
  repo: RepoRef,
  runId: number,
  signal: AbortSignal,
): Promise<RunArtifact[]> {
  const { data } = await rest.actions.listWorkflowRunArtifacts({
    ...target(repo),
    run_id: runId,
    per_page: PAGE,
    request: { signal },
  });
  return data.artifacts.map((a) => ({
    id: a.id,
    name: a.name,
    size: a.size_in_bytes,
    expired: a.expired,
  }));
}

export async function downloadArtifact(
  { rest }: Rest,
  repo: RepoRef,
  artifactId: number,
  maxBytes: number,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const res = await rest.actions.downloadArtifact({
    ...target(repo),
    artifact_id: artifactId,
    archive_format: 'zip',
    request: { signal, parseSuccessResponseBody: false },
  });
  // With that option Octokit hands over the unread body, which its types do not say.
  const body = res.data as ReadableStream<Uint8Array> | null;
  if (!body) throw new Error('GitHub returned an empty artifact');

  const chunks: Uint8Array[] = [];
  let size = 0;
  // Leaving the loop by an error cancels the stream.
  for await (const chunk of body) {
    size += chunk.byteLength;
    if (size > maxBytes) throw new ArtifactTooLargeError(maxBytes);
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

export async function getPullRefs(
  { rest }: Rest,
  repo: RepoRef,
  n: number,
  signal: AbortSignal,
): Promise<{ base_repo_id: number; head_ref: string } | null> {
  try {
    const { data } = await rest.pulls.get({
      ...target(repo),
      pull_number: n,
      request: { signal },
    });
    return { base_repo_id: data.base.repo.id, head_ref: data.head.ref };
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}
