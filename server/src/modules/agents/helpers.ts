import type {
  Agent,
  AgentVersion,
  CiFailOn,
  Provider,
  ReviewStrategy,
  RunSkill,
} from '@devdigest/shared';
import { AgentVersionConfig } from '@devdigest/shared';
import type { AgentRow, AgentVersionRow } from './repository.js';
import { isUnsafeSkillBody } from '../skills/injection.domain.js';

/**
 * Pure helpers for the agents module — DB row ⇄ DTO mapping and the
 * config-version-bump rule. No I/O; behaviour-identical to the previous inline
 * implementations.
 */

/**
 * Map a persisted agent row to the public `Agent` DTO. `skillCount` (number of
 * linked skills) is attached only when the caller loaded it.
 */
export function toAgentDto(row: AgentRow, skillCount?: number): Agent {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    provider: row.provider as Provider,
    model: row.model,
    system_prompt: row.systemPrompt,
    output_schema: row.outputSchema ?? null,
    enabled: row.enabled,
    version: row.version,
    strategy: row.strategy as ReviewStrategy,
    ci_fail_on: row.ciFailOn as CiFailOn,
    repo_intel: row.repoIntel,
    ...(skillCount !== undefined ? { skill_count: skillCount } : {}),
  };
}

/** The parts of a skill that go into the review prompt. */
export interface PromptSkill {
  name: string;
  body: string;
  enabled: boolean;
}

/** Format one skill for the prompt's `## Skills / rules` section. */
export function formatSkill(skill: Pick<PromptSkill, 'name' | 'body'>): string {
  return `### ${skill.name}\n${skill.body}`;
}

/**
 * Skills that would become NEWLY linked and whose body trips the injection check.
 * Already-linked ones are left alone so a reorder / unlink keeps working.
 */
export function unsafeNewLinks(
  requested: string[],
  alreadyLinked: ReadonlySet<string>,
  bodies: ReadonlyMap<string, string>,
): string[] {
  return requested.filter((id) => !alreadyLinked.has(id) && isUnsafeSkillBody(bodies.get(id) ?? ''));
}

/**
 * True when a linked skill takes part in a review. A globally disabled skill never
 * does, nor does one whose body trips the prompt-injection check (it may have been
 * linked before an edit made it malicious). Its attached documents follow it.
 */
export function isUsableSkill(skill: Pick<PromptSkill, 'enabled' | 'body'>): boolean {
  return skill.enabled && !isUnsafeSkillBody(skill.body);
}

/** A skill as sent to the reviewer: its identity for the run's record, and the text. */
export interface SentSkill extends RunSkill {
  text: string;
}

/**
 * The skills sent to the reviewer, from an agent's linked skills (already
 * ordered). Only usable skills are sent.
 */
export function toPromptSkills(linked: { skill: PromptSkill & RunSkill }[]): SentSkill[] {
  return linked
    .filter((l) => isUsableSkill(l.skill))
    .map(({ skill }) => ({ id: skill.id, name: skill.name, text: formatSkill(skill) }));
}

/**
 * Map a persisted `agent_versions` row to the public `AgentVersion` DTO. The
 * stored `config_json` is untyped jsonb (a snapshot from an older config shape
 * could drift), so it is parsed through `AgentVersionConfig` — a malformed
 * snapshot throws here rather than leaking an unvalidated blob to the client.
 */
export function toAgentVersionDto(row: AgentVersionRow): AgentVersion {
  return {
    agent_id: row.agentId,
    version: row.version,
    config: AgentVersionConfig.parse(row.configJson),
    created_at: row.createdAt.toISOString(),
  };
}

/** Fields whose change bumps the agent's config version (anything but `enabled`). */
export interface ConfigChangePatch {
  name?: string;
  description?: string;
  provider?: Provider;
  model?: string;
  systemPrompt?: string;
  outputSchema?: unknown;
  strategy?: ReviewStrategy;
  ciFailOn?: CiFailOn;
  repoIntel?: boolean;
}

/**
 * True when a patch changes config (vs. just toggling `enabled`) relative to the
 * existing row — a config change bumps the version and snapshots agent_versions.
 */
export function isConfigChange(
  existing: Pick<
    AgentRow,
    | 'name'
    | 'description'
    | 'provider'
    | 'model'
    | 'systemPrompt'
    | 'strategy'
    | 'ciFailOn'
    | 'repoIntel'
  >,
  patch: ConfigChangePatch,
): boolean {
  return (
    (patch.name !== undefined && patch.name !== existing.name) ||
    (patch.description !== undefined && patch.description !== existing.description) ||
    (patch.provider !== undefined && patch.provider !== existing.provider) ||
    (patch.model !== undefined && patch.model !== existing.model) ||
    (patch.systemPrompt !== undefined && patch.systemPrompt !== existing.systemPrompt) ||
    (patch.strategy !== undefined && patch.strategy !== existing.strategy) ||
    (patch.ciFailOn !== undefined && patch.ciFailOn !== existing.ciFailOn) ||
    (patch.repoIntel !== undefined && patch.repoIntel !== existing.repoIntel) ||
    patch.outputSchema !== undefined
  );
}
