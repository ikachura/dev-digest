import type { Container } from '../../platform/container.js';
import type {
  CreateSkillBody,
  Skill,
  SkillImportPreview,
  SkillImportRequest,
  SkillImportUrlRequest,
  SkillVersion,
  UpdateSkillBody,
} from '@devdigest/shared';
import { AppError } from '../../platform/errors.js';
import { DEFAULT_SKILL_SOURCE, SkillErrorCode } from './constants.js';
import { isVersionedChange } from './helpers.js';
import { withInjectionFlags } from './injection.domain.js';
import { parseSkillImport } from './import.js';
import { previewFromUrl } from './url-import.js';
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
    return (await this.repo.list(workspaceId)).map(withInjectionFlags);
  }

  /** One skill with `agent_count`, or null when absent / another workspace. */
  async get(workspaceId: string, id: string): Promise<Skill | null> {
    const skill = await this.repo.get(workspaceId, id);
    return skill ? withInjectionFlags(skill) : null;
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
    const skill = await this.repo.insert({
      workspaceId,
      name: body.name,
      description: body.description,
      type: body.type,
      source: body.source ?? DEFAULT_SKILL_SOURCE,
      body: body.body,
      enabled: body.enabled ?? true,
    });
    // A flagged body is saved on purpose (so it can be fixed); linking is what is blocked.
    return withInjectionFlags(skill);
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
    const skill = await this.repo.insert({
      workspaceId,
      name: body.name,
      description: body.description,
      type: 'convention',
      source: 'extracted',
      body: body.body,
      enabled: true,
      evidenceFiles,
    });
    return withInjectionFlags(skill);
  }

  /**
   * Update; a changed name, description, type or body bumps the version (+ snapshot). Returns null when
   * the skill is absent / in another workspace. Rename onto a taken name → 409.
   */
  async update(workspaceId: string, id: string, patch: UpdateSkillBody): Promise<Skill | null> {
    const current = await this.repo.getVersioned(workspaceId, id);
    if (!current) return null;
    if (patch.name !== undefined) await this.assertNameFree(workspaceId, patch.name, id);
    const updated = await this.repo.update(
      workspaceId,
      id,
      patch,
      isVersionedChange(current, patch),
    );
    if (!updated) return null;
    return this.get(workspaceId, id);
  }

  /**
   * Restore an older version: its name, description, type and body become the
   * live ones as a NEW version that records `restored_from`, so history is never
   * rewritten. Snapshots older than metadata tracking restore the body only.
   * Nothing different → no new version. A name now used by another skill → 409.
   * Null when the skill or the version does not exist in the workspace.
   */
  async restoreVersion(workspaceId: string, id: string, version: number): Promise<Skill | null> {
    const current = await this.repo.getVersioned(workspaceId, id);
    if (!current) return null;
    const snapshot = await this.repo.getVersion(id, version);
    if (!snapshot) return null;
    const patch: UpdateSkillBody = {
      body: snapshot.body,
      ...(snapshot.name != null ? { name: snapshot.name } : {}),
      ...(snapshot.description != null ? { description: snapshot.description } : {}),
      ...(snapshot.type != null ? { type: snapshot.type } : {}),
    };
    if (isVersionedChange(current, patch)) {
      if (patch.name !== undefined) await this.assertNameFree(workspaceId, patch.name, id);
      await this.repo.update(workspaceId, id, patch, true, version);
    }
    return this.get(workspaceId, id);
  }

  /** Delete; links in agent_skills go by cascade. False when not found. */
  async delete(workspaceId: string, id: string): Promise<boolean> {
    return this.repo.delete(workspaceId, id);
  }

  /** Version history, newest first; null when the skill is not in the workspace. */
  async listVersions(workspaceId: string, id: string): Promise<SkillVersion[] | null> {
    if (!(await this.repo.getVersioned(workspaceId, id))) return null;
    return this.repo.listVersions(id);
  }

  /** Parse an uploaded .md / .zip into a preview. Never writes anything. */
  previewImport(req: SkillImportRequest): SkillImportPreview {
    return parseSkillImport(req.filename, req.content_base64);
  }

  /** Fetch one markdown file from a URL (SSRF-fenced) into a preview. Never writes. */
  previewImportUrl(req: SkillImportUrlRequest): Promise<SkillImportPreview> {
    return previewFromUrl(req.url, req.name);
  }
}
