import type { Container } from '../../platform/container.js';
import type {
  CreateSkillBody,
  Skill,
  SkillImportPreview,
  SkillImportRequest,
  SkillVersion,
  UpdateSkillBody,
} from '@devdigest/shared';
import { AppError } from '../../platform/errors.js';
import { DEFAULT_SKILL_SOURCE, SkillErrorCode } from './constants.js';
import { isBodyChange } from './helpers.js';
import { parseSkillImport } from './import.js';
import { SkillsRepository } from './repository.js';

/**
 * Skills service: the workspace skills library (list / get / create / update /
 * delete / versions) and the import preview (parse only, never writes).
 */
export class SkillsService {
  private repo: SkillsRepository;

  constructor(container: Container) {
    this.repo = new SkillsRepository(container.db);
  }

  /** Every skill of the workspace with `agent_count`, sorted by name. */
  async list(workspaceId: string): Promise<Skill[]> {
    return this.repo.list(workspaceId);
  }

  /** One skill with `agent_count`, or null when absent / another workspace. */
  async get(workspaceId: string, id: string): Promise<Skill | null> {
    return (await this.repo.get(workspaceId, id)) ?? null;
  }

  private async assertNameFree(workspaceId: string, name: string, exceptId?: string) {
    if (await this.repo.nameTaken(workspaceId, name, exceptId)) {
      throw new AppError(
        SkillErrorCode.nameTaken,
        `A skill named "${name}" already exists in this workspace`,
        409,
      );
    }
  }

  /** Create at version 1 (+ snapshot v1). Duplicate name → 409 `skill_name_taken`. */
  async create(workspaceId: string, body: CreateSkillBody): Promise<Skill> {
    await this.assertNameFree(workspaceId, body.name);
    return this.repo.insert({
      workspaceId,
      name: body.name,
      description: body.description,
      type: body.type,
      source: body.source ?? DEFAULT_SKILL_SOURCE,
      body: body.body,
      enabled: body.enabled ?? true,
    });
  }

  /**
   * Create a skill produced by the Conventions Extractor: type `convention`,
   * source `extracted`, with the evidence file paths it was built from. Not
   * reachable through `POST /skills` (its `source` stays manual | imported_url).
   */
  async createExtracted(
    workspaceId: string,
    body: { name: string; description: string; body: string },
    evidenceFiles: string[],
  ): Promise<Skill> {
    await this.assertNameFree(workspaceId, body.name);
    return this.repo.insert({
      workspaceId,
      name: body.name,
      description: body.description,
      type: 'convention',
      source: 'extracted',
      body: body.body,
      enabled: true,
      evidenceFiles,
    });
  }

  /**
   * Update; only a changed body bumps the version (+ snapshot). Returns null when
   * the skill is absent / in another workspace. Rename onto a taken name → 409.
   */
  async update(workspaceId: string, id: string, patch: UpdateSkillBody): Promise<Skill | null> {
    const current = await this.repo.getBody(workspaceId, id);
    if (!current) return null;
    if (patch.name !== undefined) await this.assertNameFree(workspaceId, patch.name, id);
    const updated = await this.repo.update(
      workspaceId,
      id,
      patch,
      isBodyChange(current.body, patch),
    );
    if (!updated) return null;
    return this.get(workspaceId, id);
  }

  /** Delete; links in agent_skills go by cascade. False when not found. */
  async delete(workspaceId: string, id: string): Promise<boolean> {
    return this.repo.delete(workspaceId, id);
  }

  /** Version history, newest first; null when the skill is not in the workspace. */
  async listVersions(workspaceId: string, id: string): Promise<SkillVersion[] | null> {
    if (!(await this.repo.getBody(workspaceId, id))) return null;
    return this.repo.listVersions(id);
  }

  /** Parse an uploaded .md / .zip into a preview. Never writes anything. */
  previewImport(req: SkillImportRequest): SkillImportPreview {
    return parseSkillImport(req.filename, req.content_base64);
  }
}
