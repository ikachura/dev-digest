import type {
  Agent,
  CiExportInput,
  CiExportPreview,
  CiExportResult,
  CiFile,
  CiSecretStatus,
  GitHubClient,
  RepoRef,
} from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { AppError, NotFoundError } from '../../platform/errors.js';
import { AgentsService } from '../agents/service.js';
import { RepoService } from '../repos/service.js';
import {
  BUILD_COMMAND,
  EXPORT_BRANCH,
  PR_TITLE,
  RUNNER_PATH,
  SECRET_NAME,
  WORKFLOW_PATH,
} from './constants.js';
import { namesAgent } from './edited-workflow.domain.js';
import { buildAgentFiles, fingerprintOf } from './manifest.domain.js';
import { CiRepository } from './repository.js';
import { githubReason } from './result.domain.js';
import { buildWorkflow } from './workflow.domain.js';
import { buildZip } from './zip.domain.js';

const PR_BODY = `This pull request adds the DevDigest reviewer to GitHub Actions.

Before the first review, add the repository secret \`${SECRET_NAME}\` (Settings → Secrets and variables → Actions).

How to make the check required, and what it does not protect from:
https://github.com/ikachura/dev-digest/blob/main/docs/export-to-ci.md
`;

type Settings = Pick<CiExportInput, 'repo' | 'triggers' | 'post_as'>;
type Files = { path: string; contents: string }[];

/** Export of an agent to a repository: preview, state of the secret, PR or zip. */
export class ExportService {
  private agents: AgentsService;
  private repos: RepoService;
  private repo: CiRepository;

  constructor(private container: Container) {
    this.agents = new AgentsService(container);
    this.repos = new RepoService(container);
    this.repo = new CiRepository(container.db);
  }

  /** Reads the database and the built runner only, never GitHub. */
  async preview(workspaceId: string, agentId: string, settings: Settings): Promise<CiExportPreview> {
    const { agent } = await this.target(workspaceId, agentId, settings.repo);
    const { agentFiles, workflow, runner, fingerprint } = await this.generate(agent, settings);
    const installations = await this.repo.listInstallations(workspaceId);
    const latest = installations.find((i) => i.repo === settings.repo);
    return {
      files: [...agentFiles, workflow],
      runner: runner && { path: RUNNER_PATH, size: runner.size },
      build_command: BUILD_COMMAND,
      fingerprint,
      replaces: latest && latest.agentId !== agentId ? latest.agentName : null,
    };
  }

  async secretStatus(workspaceId: string, agentId: string, repo: string): Promise<CiSecretStatus> {
    const { ref } = await this.target(workspaceId, agentId, repo);
    try {
      const github = await this.container.github();
      return { status: await github.actionsSecretStatus(ref, SECRET_NAME) };
    } catch {
      return { status: 'cant_check' }; // no token: the export says so itself (AC-9)
    }
  }

  /** The installation is saved only after everything else succeeded (AC-18). */
  async export(workspaceId: string, agentId: string, input: CiExportInput): Promise<CiExportResult> {
    const { agent, ref } = await this.target(workspaceId, agentId, input.repo);
    const { agentFiles, agentSlug, workflow, runner, fingerprint } = await this.generate(agent, input);
    if (!runner) throw runnerNotBuilt('The runner has not been built.');
    if (fingerprint !== input.fingerprint) {
      throw new AppError(
        'ci_preview_outdated',
        'The agent, its skills or the runner changed after the preview was made. Look at the new preview.',
        409,
      );
    }
    const workflowText = input.workflow ?? workflow.contents;
    const check = await this.container.runnerBundle.checkWorkflow(workflowText);
    if (!check.ok) {
      if (check.reason === null) throw runnerNotBuilt('The built runner is broken or too old.');
      throw new AppError('ci_workflow_invalid', check.reason, 422);
    }
    if (input.workflow !== null && !namesAgent(input.workflow, agentSlug)) {
      throw new AppError(
        'ci_workflow_invalid',
        `The edited workflow does not run this agent: DEVDIGEST_AGENT must be "${agentSlug}". Reset the workflow to the generated one and edit it again.`,
        422,
      );
    }
    const files: Files = [
      ...agentFiles.map(({ path, contents }) => ({ path, contents })),
      { path: WORKFLOW_PATH, contents: workflowText },
      { path: RUNNER_PATH, contents: runner.contents },
    ];

    const github = await this.container.github();
    const { githubRepoId, result } = await askGitHub(async () => {
      const repository = await github.getRepository(ref);
      return {
        githubRepoId: repository.id,
        result:
          input.action === 'files'
            ? toZip(`devdigest-ci-${agentSlug}.zip`, files)
            : await openPr(github, ref, repository.default_branch, files),
      };
    });

    await this.repo.saveInstallation(workspaceId, {
      agentId,
      repo: input.repo,
      githubRepoId,
      agentVersion: agent.version,
      triggers: input.triggers,
      postAs: input.post_as,
      fingerprint: fingerprintOf(agentFiles),
      prUrl: result.pr_url,
    });
    return result;
  }

  /** The agent and the repository, both in the workspace; only OpenRouter works in CI. */
  private async target(
    workspaceId: string,
    agentId: string,
    repoName: string,
  ): Promise<{ agent: Agent; ref: RepoRef }> {
    const agent = await this.agents.get(workspaceId, agentId);
    if (!agent) throw new NotFoundError('Agent not found');
    const repo = (await this.repos.list(workspaceId)).find((r) => r.full_name === repoName);
    if (!repo) throw new NotFoundError('Repository not found');
    return { agent, ref: { owner: repo.owner, name: repo.name } };
  }

  private async generate(agent: Agent, settings: Settings) {
    if (agent.provider !== 'openrouter') {
      throw new AppError(
        'ci_provider_unsupported',
        'CI supports only agents that use OpenRouter.',
        409,
      );
    }
    const skills = await this.agents.promptSkills(agent.id);
    const { agentSlug, files: agentFiles } = buildAgentFiles(agent, skills);
    const workflow: CiFile = {
      path: WORKFLOW_PATH,
      contents: buildWorkflow({ agentSlug, triggers: settings.triggers, postAs: settings.post_as }),
      editable: true,
    };
    const runner = await this.container.runnerBundle.read();
    // Not the workflow: its settings are chosen after the preview.
    const fingerprint = fingerprintOf([
      ...agentFiles,
      ...(runner ? [{ path: RUNNER_PATH, contents: runner.contents }] : []),
    ]);
    return { agentSlug, agentFiles, workflow, runner, fingerprint };
  }
}

function runnerNotBuilt(problem: string): AppError {
  return new AppError('ci_runner_not_built', `${problem} Build it with: ${BUILD_COMMAND}`, 409, {
    build_command: BUILD_COMMAND,
  });
}

function toZip(name: string, files: Files): CiExportResult {
  return {
    status: 'zip',
    pr_url: null,
    zip: { name, base64: buildZip(files).toString('base64') },
  };
}

/** One commit on the export branch and a PR to the default branch (AC-11, AC-12, AC-17). */
async function openPr(
  github: GitHubClient,
  ref: RepoRef,
  base: string,
  files: Files,
): Promise<CiExportResult> {
  if (base === EXPORT_BRANCH) {
    throw new AppError(
      'ci_export_branch',
      `The default branch of the repository is "${EXPORT_BRANCH}", the branch that DevDigest uses for its exports. Choose another default branch.`,
      409,
    );
  }
  const open = await github.findOpenPr(ref, EXPORT_BRANCH);
  if (open && open.base !== base) {
    throw new AppError(
      'ci_export_branch',
      `The open pull request ${open.url} goes from "${EXPORT_BRANCH}" to "${open.base}", not to the default branch "${base}". Close it and try again.`,
      409,
    );
  }
  const { changed } = await github.commitFiles(ref, {
    branch: EXPORT_BRANCH,
    base,
    start_from_base: open === null,
    message: PR_TITLE,
    files,
  });
  // With an open PR: that PR already has these files and still has to be merged.
  if (!changed) return { status: 'up_to_date', pr_url: open?.url ?? null, zip: null };
  const { url } =
    open ??
    (await github.openPullRequest(ref, { title: PR_TITLE, head: EXPORT_BRANCH, base, body: PR_BODY }));
  return { status: 'pr', pr_url: url, zip: null };
}

const RIGHTS_STATUSES = [401, 403, 404];

/** GitHub's refusals as errors the wizard can explain (AC-16). */
async function askGitHub<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof AppError) throw err;
    const status = (err as { status?: number }).status;
    const code = RIGHTS_STATUSES.includes(status ?? 0) ? 'github_rights' : 'github_error';
    throw new AppError(code, githubReason(err), 502);
  }
}
