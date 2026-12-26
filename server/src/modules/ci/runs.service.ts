import PQueue from 'p-queue';
import { ArtifactTooLargeError, CiResultArtifact } from '@devdigest/shared';
import type { CiInstallation, CiRunsView, GitHubClient, RepoRef, WorkflowRun } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { AppError, NotFoundError } from '../../platform/errors.js';
import { SingleFlight } from '../../platform/single-flight.js';
import { AgentsService } from '../agents/service.js';
import { listZipEntries, readZipEntry } from '../skills/zip.js';
import {
  MAX_RESULT_BYTES,
  READ_INTERVAL_MS,
  RESULT_FILE,
  RUNS_PER_REPO,
  RUN_READ_CONCURRENCY,
  RUN_WINDOW_DAYS,
  WORKFLOW_FILE,
  artifactName,
} from './constants.js';
import { toInstallationDto, type Installation } from './installation.domain.js';
import { buildAgentFiles, fingerprintOf } from './manifest.domain.js';
import { CiRepository, type RunRecord } from './repository.js';
import {
  acceptResult,
  buildTrace,
  githubReason,
  mayHaveResult,
  onlyInstallation,
  rejected,
  runUrl,
  statusOf,
  type RunState,
} from './result.domain.js';

const DAY_MS = 24 * 60 * 60 * 1000;

const ZIP_LIMITS = {
  maxEntries: 1,
  maxEntryUncompressed: MAX_RESULT_BYTES,
  maxTotalUncompressed: MAX_RESULT_BYTES,
};

interface Log {
  warn(details: object, message: string): void;
}

/** CI runs: read from GitHub when a view asks for them, then answered from the database. */
export class RunsService {
  private agents: AgentsService;
  private repo: CiRepository;
  /** One read at a time for a workspace and repository, however many tabs ask. */
  private reads = new SingleFlight<string, string | null>();
  /** Start and error of the last read. A restart forgets them. */
  private lastRead = new Map<string, { at: number; error: string | null }>();

  constructor(private container: Container) {
    this.agents = new AgentsService(container);
    this.repo = new CiRepository(container.db);
  }

  /** With `agentId`: only its repositories, runs and installations. */
  async view(
    workspaceId: string,
    opts: { agentId?: string; limit: number; refresh: boolean },
    log: Log,
  ): Promise<CiRunsView> {
    const { agentId, limit } = opts;
    if (agentId && !(await this.agents.get(workspaceId, agentId))) {
      throw new NotFoundError('Agent not found');
    }
    const inScope = (i: Installation) => !agentId || i.agentId === agentId;
    const installed = (await this.repo.listInstallations(workspaceId)).filter(inScope);
    const repos = [...new Set(installed.map((i) => i.repo))];
    const errors = await Promise.all(
      repos.map(async (repo) => ({
        repo,
        message: await this.read(workspaceId, repo, opts.refresh, log),
      })),
    );

    const runs = await this.repo.listRuns(workspaceId, { agentId, limit });
    return {
      runs: runs.slice(0, limit),
      has_more: runs.length > limit,
      installations_total: installed.length,
      installations: agentId ? await this.installationsOf(workspaceId, agentId) : null,
      read_failures: errors.flatMap(({ repo, message }) => (message ? [{ repo, message }] : [])),
    };
  }

  private async installationsOf(workspaceId: string, agentId: string): Promise<CiInstallation[]> {
    const agent = await this.agents.get(workspaceId, agentId);
    if (!agent) return []; // deleted meanwhile
    const { files } = buildAgentFiles(agent, await this.agents.promptSkills(agentId));
    const fingerprint = fingerprintOf(files);
    const all = await this.repo.listInstallations(workspaceId);
    const lastRuns = await this.repo.lastRuns(workspaceId, agentId);
    return all
      .filter((i) => i.agentId === agentId)
      .map((i) => toInstallationDto(i, all, fingerprint, lastRuns.get(i.id) ?? null));
  }

  /** Never throws: the error text, or null. At most once in 60 s, except on `refresh`. */
  private read(
    workspaceId: string,
    repo: string,
    refresh: boolean,
    log: Log,
  ): Promise<string | null> {
    const key = `${workspaceId}:${repo}`;
    const last = this.lastRead.get(key);
    const fresh = last !== undefined && Date.now() - last.at < READ_INTERVAL_MS;
    if (fresh && !refresh && !this.reads.has(key)) return Promise.resolve(last.error);
    return this.reads.run(key, async () => {
      // From the start of the read: a tab asks again 60 s after it, not after the end.
      const at = Date.now();
      const error = await this.readRepository(workspaceId, repo, log).catch(githubReason);
      this.lastRead.set(key, { at, error });
      return error;
    });
  }

  private async readRepository(workspaceId: string, repo: string, log: Log): Promise<string | null> {
    const github = await this.container.github();
    const [owner = '', name = ''] = repo.split('/');
    const ref = { owner, name };
    // First, because a missing workflow is not an error, but a missing repository is.
    const { id } = await github.getRepository(ref);
    const runs = await github.listWorkflowRuns(ref, {
      workflow: WORKFLOW_FILE,
      createdAfter: new Date(Date.now() - RUN_WINDOW_DAYS * DAY_MS),
      limit: RUNS_PER_REPO,
    });
    const saved = await this.repo.savedRuns(workspaceId, id, runs.map((r) => r.id));
    const toRead = runs.filter((run) => {
      const row = saved.get(run.id);
      return !row || row.attempt < run.attempt || (row.attempt === run.attempt && row.status === 'running');
    });
    const installations = await this.repo.listInstallations(workspaceId);

    // A failed run stays unsaved for the next read and does not stop the others.
    let error: string | null = null;
    await new PQueue({ concurrency: RUN_READ_CONCURRENCY }).addAll(
      toRead.map((run) => async () => {
        try {
          const record = await readRun(github, ref, run, installations);
          await this.repo.saveRun(workspaceId, { ...record, repo, run }).catch((err: unknown) => {
            log.warn({ err, repo, run: run.id }, 'CI run was not saved');
            throw new AppError('ci_run_not_saved', `Run ${run.id} could not be saved`, 500);
          });
        } catch (err) {
          error ??= githubReason(err);
        }
      }),
    );
    return error;
  }
}

async function readRun(
  github: GitHubClient,
  ref: RepoRef,
  run: WorkflowRun,
  installations: Installation[],
): Promise<Omit<RunRecord, 'repo' | 'run'>> {
  const notAccepted = (state: RunState) => ({
    state,
    installation: onlyInstallation(run, installations),
    accepted: null,
  });

  const artifact = mayHaveResult(run)
    ? (await github.listRunArtifacts(ref, run.id)).find((a) => a.name === artifactName(run.attempt))
    : undefined;
  const state = statusOf(run, artifact);
  if (state) return notAccepted(state);

  const result = await downloadResult(github, ref, artifact!.id);
  const pull = result && (await github.getPullRefs(ref, result.pr_number));
  const checked = acceptResult(result, run, pull, installations);
  if (!checked.ok) return notAccepted(rejected(checked.reason));
  const url = runUrl(`${ref.owner}/${ref.name}`, run.id);
  return {
    state: { status: result!.findings_count > 0 ? 'succeeded' : 'no_findings', reason: null },
    installation: checked.installation,
    accepted: { result: checked.result, trace: buildTrace(checked.result, url) },
  };
}

/** Null = not a valid result: too large, not a zip with exactly the one file, or not the schema. */
async function downloadResult(
  github: GitHubClient,
  ref: RepoRef,
  artifactId: number,
): Promise<CiResultArtifact | null> {
  let zip: Buffer;
  try {
    zip = Buffer.from(await github.downloadArtifact(ref, artifactId, MAX_RESULT_BYTES));
  } catch (err) {
    if (err instanceof ArtifactTooLargeError) return null;
    throw err;
  }
  try {
    const [entry, ...others] = listZipEntries(zip, ZIP_LIMITS);
    if (!entry || others.length > 0 || entry.name !== RESULT_FILE) return null;
    const parsed = CiResultArtifact.safeParse(
      JSON.parse(readZipEntry(zip, entry, ZIP_LIMITS).toString('utf8')),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
