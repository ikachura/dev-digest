import type { Container } from '../../platform/container.js';
import type {
  Agent,
  AgentSkillLink,
  AgentVersion,
  CiFailOn,
  ModelInfo,
  Provider,
  ReviewStrategy,
} from '@devdigest/shared';
import { AppError, NotFoundError } from '../../platform/errors.js';
import { AgentErrorCode } from './constants.js';
import { AgentsRepository, type AgentRow } from './repository.js';
import {
  isUsableSkill,
  toAgentDto,
  toAgentVersionDto,
  toPromptSkills,
  unsafeNewLinks,
  type SentSkill,
} from './helpers.js';

/**
 * A2 — agents service. Business logic for the Agents tab + Agent Editor.
 * Provider/model selection uses the LLM adapter's dynamic model list.
 *
 * An Agent = provider + model + system_prompt + linked skills + output_schema +
 * enabled. Config changes are versioned via `agent_versions` (repository).
 */

// Re-exported for backwards compatibility; implementation lives in ./helpers.
export { toAgentDto } from './helpers.js';

export interface CreateAgentInput {
  name: string;
  description?: string;
  provider: Provider;
  model: string;
  system_prompt: string;
  output_schema?: unknown;
  strategy?: ReviewStrategy;
  ci_fail_on?: CiFailOn;
  repo_intel?: boolean;
  enabled?: boolean;
}

export interface UpdateAgentInput {
  name?: string;
  description?: string;
  provider?: Provider;
  model?: string;
  system_prompt?: string;
  output_schema?: unknown;
  strategy?: ReviewStrategy;
  ci_fail_on?: CiFailOn;
  repo_intel?: boolean;
  enabled?: boolean;
}

export class AgentsService {
  private repo: AgentsRepository;

  constructor(private container: Container) {
    this.repo = new AgentsRepository(container.db);
  }

  async list(workspaceId: string): Promise<Agent[]> {
    const rows = await this.repo.list(workspaceId);
    const counts = await this.repo.skillCounts(rows.map((r) => r.id));
    return rows.map((r) => toAgentDto(r, counts.get(r.id) ?? 0));
  }

  async get(workspaceId: string, id: string): Promise<Agent | undefined> {
    const row = await this.repo.getById(workspaceId, id);
    return row ? this.withSkillCount(row) : undefined;
  }

  private async withSkillCount(row: AgentRow): Promise<Agent> {
    const counts = await this.repo.skillCounts([row.id]);
    return toAgentDto(row, counts.get(row.id) ?? 0);
  }

  /** Delete an agent (and its versions/skill-links, via cascade). */
  async delete(workspaceId: string, id: string): Promise<boolean> {
    return this.repo.deleteById(workspaceId, id);
  }

  async create(workspaceId: string, input: CreateAgentInput, userId?: string): Promise<Agent> {
    const row = await this.repo.insert({
      workspaceId,
      name: input.name,
      description: input.description,
      provider: input.provider,
      model: input.model,
      systemPrompt: input.system_prompt,
      outputSchema: input.output_schema,
      ...(input.strategy !== undefined ? { strategy: input.strategy } : {}),
      ...(input.ci_fail_on !== undefined ? { ciFailOn: input.ci_fail_on } : {}),
      ...(input.repo_intel !== undefined ? { repoIntel: input.repo_intel } : {}),
      enabled: input.enabled,
      createdBy: userId ?? null,
    });
    return toAgentDto(row, 0);
  }

  async update(
    workspaceId: string,
    id: string,
    patch: UpdateAgentInput,
  ): Promise<Agent | undefined> {
    const row = await this.repo.update(workspaceId, id, {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.description !== undefined ? { description: patch.description } : {}),
      ...(patch.provider !== undefined ? { provider: patch.provider } : {}),
      ...(patch.model !== undefined ? { model: patch.model } : {}),
      ...(patch.system_prompt !== undefined ? { systemPrompt: patch.system_prompt } : {}),
      ...(patch.output_schema !== undefined ? { outputSchema: patch.output_schema } : {}),
      ...(patch.strategy !== undefined ? { strategy: patch.strategy } : {}),
      ...(patch.ci_fail_on !== undefined ? { ciFailOn: patch.ci_fail_on } : {}),
      ...(patch.repo_intel !== undefined ? { repoIntel: patch.repo_intel } : {}),
      ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
    });
    return row ? this.withSkillCount(row) : undefined;
  }

  /**
   * Config history for an agent, newest version first. Workspace-scoped: returns
   * undefined when the agent isn't in this workspace (the route maps that to 404)
   * so version snapshots can't be read across tenants.
   */
  async listVersions(workspaceId: string, agentId: string): Promise<AgentVersion[] | undefined> {
    const agent = await this.repo.getById(workspaceId, agentId);
    if (!agent) return undefined;
    const rows = await this.repo.listVersions(agentId);
    return rows.map(toAgentVersionDto);
  }

  /**
   * A single config snapshot for an agent. Returns undefined when the agent isn't
   * in this workspace OR that version was never recorded (route → 404).
   */
  async getVersion(
    workspaceId: string,
    agentId: string,
    version: number,
  ): Promise<AgentVersion | undefined> {
    const agent = await this.repo.getById(workspaceId, agentId);
    if (!agent) return undefined;
    const row = await this.repo.getVersion(agentId, version);
    return row ? toAgentVersionDto(row) : undefined;
  }

  /** Linked skills for an agent as AgentSkillLink[] (ordered). */
  async skillLinks(agentId: string): Promise<AgentSkillLink[]> {
    const links = await this.repo.linkedSkills(agentId);
    return links.map((l) => ({ agent_id: agentId, skill_id: l.skill.id, order: l.order }));
  }

  /**
   * The skills for an agent's review prompt: linked skills in link order, globally
   * disabled ones dropped, `text` formatted by `formatSkill`. Empty when
   * nothing is linked — the caller then omits the prompt section entirely.
   * The caller has already resolved the agent inside its workspace.
   */
  async promptSkills(agentId: string): Promise<SentSkill[]> {
    return toPromptSkills(await this.repo.linkedSkills(agentId));
  }

  /**
   * The skills whose text `promptSkills` sends, in the same order. The caller has
   * already resolved the agent inside its workspace.
   */
  async usableSkills(agentId: string): Promise<{ id: string; name: string }[]> {
    const linked = await this.repo.linkedSkills(agentId);
    return linked
      .filter((l) => isUsableSkill(l.skill))
      .map((l) => ({ id: l.skill.id, name: l.skill.name }));
  }

  /** Agents of the workspace, enabled or not, that use at least one of the skills. */
  async agentIdsUsingSkills(workspaceId: string, skillIds: string[]): Promise<string[]> {
    const links = await this.repo.linksToSkills(workspaceId, skillIds);
    return [...new Set(links.filter((l) => isUsableSkill(l.skill)).map((l) => l.agentId))];
  }

  /**
   * Set / reorder the agent's linked skills. If `skillIds` is provided, replaces
   * the whole set in that order. Returns the resulting ordered links.
   */
  async setSkills(
    workspaceId: string,
    agentId: string,
    skillIds: string[],
  ): Promise<AgentSkillLink[] | undefined> {
    const agent = await this.repo.getById(workspaceId, agentId);
    if (!agent) return undefined;
    await this.assertSkillsInWorkspace(workspaceId, skillIds);
    await this.assertSafeToLink(workspaceId, agentId, skillIds);
    await this.repo.setSkills(agentId, skillIds);
    return this.skillLinks(agentId);
  }

  /** Reject skill ids that don't belong to the workspace (404, same as unknown). */
  private async assertSkillsInWorkspace(workspaceId: string, skillIds: string[]): Promise<void> {
    const unique = [...new Set(skillIds)];
    const found = await this.repo.skillIdsInWorkspace(workspaceId, unique);
    const missing = unique.filter((id) => !found.has(id));
    if (missing.length > 0) throw new NotFoundError('Skill not found', { skill_ids: missing });
  }

  /**
   * Refuse to link a skill whose body trips the prompt-injection check (409
   * `skill_unsafe`). Only new links are checked: one linked before its body was
   * flagged can still be reordered or unlinked (and is never sent to the model).
   */
  private async assertSafeToLink(workspaceId: string, agentId: string, skillIds: string[]) {
    const linked = new Set((await this.repo.linkedSkills(agentId)).map((l) => l.skill.id));
    const bodies = await this.repo.skillBodies(workspaceId, skillIds.filter((id) => !linked.has(id)));
    const unsafe = unsafeNewLinks(skillIds, linked, bodies);
    if (unsafe.length > 0) {
      throw new AppError(
        AgentErrorCode.skillUnsafe,
        'This skill contains suspicious instructions and cannot be linked to an agent until they are removed',
        409,
        { skill_ids: unsafe },
      );
    }
  }

  /** Link a single skill (append or set order) — additive to existing links. */
  async linkSkill(
    workspaceId: string,
    agentId: string,
    skillId: string,
    order?: number,
  ): Promise<AgentSkillLink[] | undefined> {
    const agent = await this.repo.getById(workspaceId, agentId);
    if (!agent) return undefined;
    await this.assertSkillsInWorkspace(workspaceId, [skillId]);
    await this.assertSafeToLink(workspaceId, agentId, [skillId]);
    const existing = await this.repo.linkedSkills(agentId);
    const resolvedOrder = order ?? existing.length;
    await this.repo.linkSkill(agentId, skillId, resolvedOrder);
    return this.skillLinks(agentId);
  }

  /**
   * Dynamic model list from the provider adapter's /models. Degrades gracefully
   * to [] if the provider key is not configured (the editor still renders).
   */
  async listModels(provider: Provider): Promise<ModelInfo[]> {
    try {
      const llm = await this.container.llm(provider);
      return await llm.listModels();
    } catch {
      return [];
    }
  }
}
