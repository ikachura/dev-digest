import type {
  ConventionCandidate,
  ConventionList,
  CreateConventionSkillBody,
  ExtractConventionsResult,
  Skill,
  UpdateConventionBody,
} from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { AppError, NotFoundError, ValidationError } from '../../platform/errors.js';
import { readContainedFile } from '../../platform/contained-read.js';
import { resolveFeatureModel } from '../settings/feature-models.js';
import { SkillsService } from '../skills/service.js';
import {
  CONFIG_FILES,
  ConventionErrorCode,
  EXTRACTION_SCHEMA_NAME,
  EXTRACTION_SYSTEM_PROMPT,
  SAMPLE_FILE_COUNT,
} from './constants.js';
import {
  buildExtractionUserMessage,
  ConventionExtraction,
  groundCandidates,
  sortConventions,
  type SampleFile,
} from './helpers.js';
import { ConventionsRepository, type RepoForConventions } from './repository.js';

/**
 * Conventions Extractor (HW2).
 *   extract: code picks the files (repo configs + repoIntel.getConventionSamples)
 *            → ONE structured LLM call → code checks every candidate's evidence
 *            (file sampled + snippet found) → replace pending rows.
 *   list / update (rule, accept/reject) / createSkill (accepted → `convention`
 *   skill with source `extracted`, through SkillsService).
 */
export class ConventionsService {
  private repo: ConventionsRepository;
  private skills: SkillsService;

  constructor(private container: Container) {
    this.repo = new ConventionsRepository(container.db);
    this.skills = new SkillsService(container);
  }

  private async requireRepo(workspaceId: string, repoId: string): Promise<RepoForConventions> {
    const repo = await this.repo.getRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repo not found');
    return repo;
  }

  async list(workspaceId: string, repoId: string): Promise<ConventionList> {
    await this.requireRepo(workspaceId, repoId);
    const [items, lastScanAt] = await Promise.all([
      this.repo.list(workspaceId, repoId),
      this.repo.lastScanAt(workspaceId, repoId),
    ]);
    return { items: sortConventions(items), last_scan_at: lastScanAt };
  }

  /** Read the files the model will see. Order: configs first, then ranked sources. */
  private async collectSamples(repoId: string, clonePath: string): Promise<SampleFile[]> {
    const ranked = await this.container.repoIntel.getConventionSamples(repoId, SAMPLE_FILE_COUNT);
    if (ranked.length === 0) {
      throw new AppError(
        ConventionErrorCode.repoNotIndexed,
        'The repo is not indexed yet — refresh it and wait for indexing to finish, then re-run.',
        409,
      );
    }
    const paths = [...CONFIG_FILES, ...ranked.filter((p) => !(CONFIG_FILES as readonly string[]).includes(p))];
    const files: SampleFile[] = [];
    for (const path of paths) {
      const content = await readContainedFile(clonePath, path);
      if (content !== null && content.trim()) files.push({ path, content });
    }
    return files;
  }

  async extract(workspaceId: string, repoId: string): Promise<ExtractConventionsResult> {
    const repo = await this.requireRepo(workspaceId, repoId);
    if (!repo.clonePath) {
      throw new AppError(
        ConventionErrorCode.repoNotCloned,
        'The repo has no local clone yet — refresh it first.',
        409,
      );
    }
    const files = await this.collectSamples(repo.id, repo.clonePath);
    const choice = await resolveFeatureModel(this.container, workspaceId, 'conventions');
    const llm = await this.container.llm(choice.provider);
    const result = await llm.completeStructured({
      model: choice.model,
      schema: ConventionExtraction,
      schemaName: EXTRACTION_SCHEMA_NAME,
      messages: [
        { role: 'system', content: EXTRACTION_SYSTEM_PROMPT },
        { role: 'user', content: buildExtractionUserMessage(repo.fullName, files) },
      ],
      temperature: 0.2,
    });

    // Every scan starts over: model output differs run to run, so earlier
    // accept/reject decisions are not carried into the new list.
    const { kept, dropped } = groundCandidates(result.data.candidates, files);
    await this.repo.replaceAll(workspaceId, repoId, kept);
    const list = await this.list(workspaceId, repoId);
    return { ...list, sampled_files: files.map((f) => f.path), dropped };
  }

  async update(
    workspaceId: string,
    repoId: string,
    id: string,
    patch: UpdateConventionBody,
  ): Promise<ConventionCandidate> {
    const updated = await this.repo.update(workspaceId, repoId, id, patch);
    if (!updated) throw new NotFoundError('Convention not found');
    return updated;
  }

  /** Build a skill from accepted conventions; any other id → 422. */
  async createSkill(
    workspaceId: string,
    repoId: string,
    body: CreateConventionSkillBody,
  ): Promise<Skill> {
    await this.requireRepo(workspaceId, repoId);
    const ids = [...new Set(body.convention_ids)];
    const accepted = await this.repo.acceptedByIds(workspaceId, repoId, ids);
    if (accepted.length !== ids.length) {
      throw new ValidationError('Only accepted conventions of this repo can go into a skill', {
        code: ConventionErrorCode.notAccepted,
      });
    }
    const evidenceFiles = [...new Set(accepted.map((c) => c.evidence_path).filter(Boolean))];
    return this.skills.createExtracted(
      workspaceId,
      { name: body.name, description: body.description, body: body.body },
      evidenceFiles,
    );
  }
}
