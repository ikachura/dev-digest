import type {
  AttachedDocument,
  ContextDocument,
  ContextDocumentContent,
  ContextSkipReason,
  ContextVersion,
  DocumentAttachments,
  ProjectContextList,
  RepoRef,
} from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { AppError, NotFoundError } from '../../platform/errors.js';
import { withTimeout } from '../../platform/resilience.js';
import { AgentsService } from '../agents/service.js';
import { scanSkillBody } from '../skills/injection.domain.js';
import { SkillsService } from '../skills/service.js';
import {
  CONTEXT_TOKEN_LIMIT,
  ContextErrorCode,
  MAX_DOCUMENT_BYTES,
  MAX_DOCUMENT_FLAGS,
  MAX_LISTED_DOCUMENTS,
  REFRESH_TIMEOUT_MS,
  TRUNCATED_MARK,
} from './constants.js';
import { DocumentStore, type TextFacts } from './document-store.js';
import { ProjectContextRepository } from './repository.js';
import {
  cutToBudget,
  describeSelection,
  mergePaths,
  planLimit,
  type LimitOutcome,
  type SelectedPath,
} from './selection.domain.js';
import type {
  ContextRepo,
  DocumentOwner,
  FoundDocument,
  ReviewDocument,
  ReviewDocuments,
} from './types.js';

/** A selected document as found in the clone now. */
interface CheckedDocument extends SelectedPath {
  found: FoundDocument | null;
  facts: TextFacts | null;
  /** Why it cannot be sent, whatever the limit; null when it can. */
  problem: Exclude<ContextSkipReason, 'over_limit'> | null;
  /** Null when `problem` is set. */
  limit: LimitOutcome | null;
}

type ReportError = (what: 'refresh' | 'reindex', err: unknown) => void;

/**
 * Project context (SPEC-01): the markdown documents of a repository's local clone
 * and their attachments to agents and skills. Reads the clone only; `refresh` is
 * the one method that uses the network.
 */
export class ProjectContextService {
  private readonly repo: ProjectContextRepository;
  private readonly store: DocumentStore;
  private readonly agents: AgentsService;
  private readonly skills: SkillsService;

  constructor(private container: Container) {
    this.repo = new ProjectContextRepository(container.db);
    this.store = new DocumentStore(container.config.contextFolders, () => container.tokenizer);
    this.agents = new AgentsService(container);
    this.skills = new SkillsService(container);
  }

  /** The first 500 documents of the repository by path, and the version they come from. */
  async list(workspaceId: string, repoId: string): Promise<ProjectContextList> {
    return this.listOf(await this.requireRepo(workspaceId, repoId));
  }

  private async listOf(repo: ContextRepo): Promise<ProjectContextList> {
    const root = await this.cloneRoot(repo);
    if (!root) {
      return {
        repo_id: repo.id,
        has_clone: false,
        version: null,
        folders: this.container.config.contextFolders,
        documents: [],
        total: 0,
        hidden: 0,
      };
    }
    const [scan, version] = await Promise.all([this.store.scan(root), this.version(repo)]);
    const all = [...scan.values()];
    const documents = await Promise.all(
      all.slice(0, MAX_LISTED_DOCUMENTS).map(async (found): Promise<ContextDocument> => {
        const tooLarge = found.size > MAX_DOCUMENT_BYTES;
        return {
          path: found.path,
          type: found.type,
          size: found.size,
          status: tooLarge ? 'too_large' : 'ok',
          suspicious: !tooLarge && (await this.store.isSuspicious(root, found)),
        };
      }),
    );
    return {
      repo_id: repo.id,
      has_clone: true,
      version,
      folders: this.container.config.contextFolders,
      documents,
      total: all.length,
      hidden: all.length - documents.length,
    };
  }

  /** One document with its text; the text of a too large one is never read. */
  async document(workspaceId: string, repoId: string, path: string): Promise<ContextDocumentContent> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const root = await this.cloneRoot(repo);
    const found = root ? (await this.store.scan(root)).get(path) : undefined;
    if (!root || !found) throw new NotFoundError('Document not found');

    const result =
      found.size > MAX_DOCUMENT_BYTES
        ? ({ ok: false, reason: 'too_large' } as const)
        : await this.store.read(root, path);
    if (!result.ok && result.reason === 'not_found') throw new NotFoundError('Document not found');
    if (!result.ok && result.reason === 'unreadable') {
      throw new AppError(ContextErrorCode.unreadable, 'This file cannot be read as UTF-8 text', 422);
    }
    return {
      path,
      type: found.type,
      size: result.ok ? result.size : found.size,
      status: result.ok ? 'ok' : 'too_large',
      content: result.ok ? result.text : null,
      injection_flags: result.ok ? scanSkillBody(result.text).slice(0, MAX_DOCUMENT_FLAGS) : [],
      used_by_agents: await this.countAgents(workspaceId, repoId, path),
    };
  }

  /** Agents that have the document attached or get it from a usable skill, each counted once. */
  private async countAgents(workspaceId: string, repoId: string, path: string): Promise<number> {
    const [own, skillIds] = await Promise.all([
      this.repo.agentIdsWithDocument(workspaceId, repoId, path),
      this.repo.skillIdsWithDocument(workspaceId, repoId, path),
    ]);
    const inherited = await this.agents.agentIdsUsingSkills(workspaceId, skillIds);
    return new Set([...own, ...inherited]).size;
  }

  /**
   * Bring the clone to the latest commit of its default branch and return the new
   * list; the code index follows in the background. `reportError` gets the details
   * that the caller of the API must not see.
   */
  async refresh(
    workspaceId: string,
    repoId: string,
    reportError: ReportError,
  ): Promise<ProjectContextList> {
    const repo = await this.requireRepo(workspaceId, repoId);
    if (!(await this.cloneRoot(repo))) {
      throw new AppError(ContextErrorCode.noClone, 'This repository has no local clone yet', 409);
    }
    try {
      // After a sync the documents are fresh; a failed index run only leaves the code index behind.
      const syncing = this.container.repoIntel.syncClone(repoId, (err) => reportError('reindex', err));
      await withTimeout(syncing, REFRESH_TIMEOUT_MS);
    } catch (err) {
      reportError('refresh', err);
      throw new AppError(
        ContextErrorCode.refreshFailed,
        'The latest version could not be loaded from the remote repository',
        502,
      );
    }
    return this.listOf(repo);
  }

  /** The owner's documents in this repository, with what a review would do to them. */
  async attachments(
    workspaceId: string,
    owner: DocumentOwner,
    repoId: string,
  ): Promise<DocumentAttachments> {
    const repo = await this.requireOwnerAndRepo(workspaceId, owner, repoId);
    return this.attachmentsOf(owner, repo);
  }

  private async attachmentsOf(owner: DocumentOwner, repo: ContextRepo): Promise<DocumentAttachments> {
    const checked = await this.check(repo, await this.selectPaths(owner, repo.id));
    return {
      repo_id: repo.id,
      attached: checked.filter((d) => d.via === null).map(toAttachedDocument),
      inherited: checked.flatMap((d) =>
        d.via ? [{ ...toAttachedDocument(d), via_skill: d.via }] : [],
      ),
      total_tokens: checked.reduce((sum, d) => sum + (d.facts?.tokens ?? 0), 0),
      token_limit: CONTEXT_TOKEN_LIMIT,
      over_limit: checked.flatMap(({ path, limit }) =>
        limit && limit.outcome !== 'full' ? [{ path, outcome: limit.outcome }] : [],
      ),
    };
  }

  /**
   * Save the owner's full ordered list for this repository. Only new paths must be
   * attachable: a document that went missing or grew too large can stay in the list.
   */
  async setAttachments(
    workspaceId: string,
    owner: DocumentOwner,
    repoId: string,
    paths: string[],
  ): Promise<DocumentAttachments> {
    const repo = await this.requireOwnerAndRepo(workspaceId, owner, repoId);
    const saved = new Set(await this.repo.attachedPaths(owner, repoId));
    const added = paths.filter((path) => !saved.has(path));
    if (added.length > 0) {
      const root = await this.cloneRoot(repo);
      const documents = root ? await this.store.scan(root) : null;
      const refused = added.filter((path) => {
        const found = documents?.get(path);
        return !found || found.size > MAX_DOCUMENT_BYTES;
      });
      if (refused.length > 0) {
        throw new AppError(
          ContextErrorCode.notAttachable,
          'Only documents listed for this repository and not larger than 256 KB can be attached',
          422,
          { paths: refused },
        );
      }
    }
    await this.repo.replacePaths(owner, repoId, paths);
    return this.attachmentsOf(owner, repo);
  }

  /**
   * The attached documents for one review run, own ones first, then those of the
   * agent's usable skills. A document that cannot be sent is reported in `skipped`
   * and never fails the run. The caller has resolved the agent in the workspace.
   */
  async forReview(input: {
    workspaceId: string;
    agentId: string;
    repoId: string;
  }): Promise<ReviewDocuments> {
    const selected = await this.selectPaths({ kind: 'agent', id: input.agentId }, input.repoId);
    const repo =
      selected.length > 0
        ? await this.repo.repoInWorkspace(input.workspaceId, input.repoId)
        : undefined;
    const root = repo?.clonePath ?? '';

    const docs: ReviewDocument[] = [];
    const skipped: ReviewDocuments['skipped'] = [];
    for (const { path, facts, problem, limit } of await this.check(repo, selected)) {
      if (problem) {
        skipped.push({ path, reason: problem });
        continue;
      }
      if (!facts || !limit || limit.outcome === 'skipped') {
        skipped.push({ path, reason: 'over_limit' });
        continue;
      }
      const result = await this.store.read(root, path);
      if (!result.ok) {
        skipped.push({ path, reason: result.reason });
      } else if (limit.outcome === 'cut') {
        docs.push({ path, cut: true, ...cutToBudget(result.text, limit.budget, this.container.tokenizer) });
      } else {
        docs.push({ path, cut: false, text: result.text, tokens: facts.tokens });
      }
    }
    const totalTokens = docs.reduce((sum, d) => sum + d.tokens, 0);
    return {
      attachedCount: selected.length,
      docs,
      skipped,
      totalTokens,
      logLines: describeSelection(selected.length, docs, skipped, totalTokens),
    };
  }

  /**
   * The documents of all enabled agents of the workspace for one repository: agents in
   * list order, each one's in prompt order, every path once at its first place. The
   * texts are whole, the caller has a budget of its own. An empty document has nothing
   * to send, so it is in neither list.
   */
  async forEnabledAgents(input: { workspaceId: string; repoId: string }): Promise<{
    docs: { path: string; text: string }[];
    unread: { path: string; reason: ContextSkipReason }[];
  }> {
    const repo = await this.requireRepo(input.workspaceId, input.repoId);
    const agents = (await this.agents.list(input.workspaceId)).filter((agent) => agent.enabled);
    const selected = await Promise.all(
      agents.map((agent) => this.selectPaths({ kind: 'agent', id: agent.id }, repo.id)),
    );
    const paths = [...new Set(selected.flat().map((item) => item.path))];
    if (paths.length === 0) return { docs: [], unread: [] };

    const root = await this.cloneRoot(repo);
    if (!root) return { docs: [], unread: paths.map((path) => ({ path, reason: 'no_clone' })) };
    const documents = await this.store.scan(root);
    const results = await Promise.all(
      paths.map(async (path) => {
        if (!documents.has(path)) return { path, ok: false, reason: 'not_found' } as const;
        return { path, ...(await this.store.read(root, path)) };
      }),
    );
    return {
      docs: results.flatMap((r) => (r.ok && r.text.trim() ? [{ path: r.path, text: r.text }] : [])),
      unread: results.flatMap((r) => (r.ok ? [] : [{ path: r.path, reason: r.reason }])),
    };
  }

  private async selectPaths(owner: DocumentOwner, repoId: string): Promise<SelectedPath[]> {
    const own = await this.repo.attachedPaths(owner, repoId);
    if (owner.kind === 'skill') return mergePaths(own, []);
    const skills = await this.agents.usableSkills(owner.id);
    const bySkill = await this.repo.skillPaths(skills.map((s) => s.id), repoId);
    return mergePaths(
      own,
      skills.map((skill) => ({ skill, paths: bySkill.get(skill.id) ?? [] })),
    );
  }

  /** Look every path up in the clone and apply the limit; the tabs and the run share this. */
  private async check(
    repo: ContextRepo | undefined,
    selected: SelectedPath[],
  ): Promise<CheckedDocument[]> {
    if (selected.length === 0) return [];
    const root = repo ? await this.cloneRoot(repo) : null;
    const documents = root ? await this.store.scan(root) : null;
    const checked = await Promise.all(
      selected.map(async (item): Promise<CheckedDocument> => {
        const failed = (problem: CheckedDocument['problem'], found: FoundDocument | null = null) => ({
          ...item,
          found,
          facts: null,
          problem,
          limit: null,
        });
        if (!root || !documents) return failed('no_clone');
        const found = documents.get(item.path);
        if (!found) return failed('not_found');
        if (found.size > MAX_DOCUMENT_BYTES) return failed('too_large', found);
        const result = await this.store.facts(root, found);
        if (!result.ok) return failed(result.reason, found);
        const problem = result.facts.empty ? 'empty' : null;
        return { ...item, found, facts: result.facts, problem, limit: null };
      }),
    );
    const sendable = checked.filter((d) => d.problem === null);
    const plan = planLimit(
      sendable.map((d) => d.facts?.tokens ?? 0),
      CONTEXT_TOKEN_LIMIT,
      this.container.tokenizer.count(TRUNCATED_MARK),
    );
    sendable.forEach((d, i) => (d.limit = plan[i] ?? null));
    return checked;
  }

  private async requireRepo(workspaceId: string, repoId: string): Promise<ContextRepo> {
    const repo = await this.repo.repoInWorkspace(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repository not found');
    return repo;
  }

  private async requireOwnerAndRepo(
    workspaceId: string,
    owner: DocumentOwner,
    repoId: string,
  ): Promise<ContextRepo> {
    const found =
      owner.kind === 'agent'
        ? await this.agents.get(workspaceId, owner.id)
        : await this.skills.get(workspaceId, owner.id);
    if (!found) throw new NotFoundError(owner.kind === 'agent' ? 'Agent not found' : 'Skill not found');
    return this.requireRepo(workspaceId, repoId);
  }

  private async cloneRoot(repo: ContextRepo): Promise<string | null> {
    return (await this.store.hasClone(repo.clonePath)) ? repo.clonePath : null;
  }

  /** The commit the clone is on; null when git cannot tell. */
  private async version(repo: ContextRepo): Promise<ContextVersion | null> {
    const ref: RepoRef = { owner: repo.owner, name: repo.name };
    try {
      const [latest] = await this.container.git.log(ref);
      return latest ? { sha: latest.sha, committed_at: latest.date } : null;
    } catch {
      return null;
    }
  }
}

function toAttachedDocument({ path, found, facts, problem }: CheckedDocument): AttachedDocument {
  // An empty or unreadable file is there, so its row is an ordinary one.
  const status =
    problem === 'too_large' ? 'too_large' : problem === 'not_found' || problem === 'no_clone' ? 'not_found' : 'ok';
  return {
    path,
    type: found?.type ?? null,
    size: found?.size ?? null,
    status,
    tokens: facts?.tokens ?? null,
    suspicious: facts?.suspicious ?? false,
  };
}
