/* Pure helpers for the Skills tab — no React, unit-tested in helpers.test.ts.
   Model: `enabledIds` = ids of the skills linked to the agent, in prompt order. */
import type { AgentSkillLink, Skill } from "@devdigest/shared";

export { moveItem, toggleId as toggleSkill } from "../../../../../../../lib/ordered-list";

/** Linked skill ids in prompt order (links sorted by `order`). */
export function linkedIds(links: readonly AgentSkillLink[]): string[] {
  return [...links].sort((a, b) => a.order - b.order).map((l) => l.skill_id);
}

/**
 * Enabled skills first, in `enabledIds` order; unlinked skills below,
 * alphabetically by name. Ids without a matching skill are ignored.
 */
export function splitSkills(
  skills: readonly Skill[],
  enabledIds: readonly string[],
): { enabled: Skill[]; unlinked: Skill[] } {
  const byId = new Map(skills.map((sk) => [sk.id, sk]));
  const enabled = enabledIds.flatMap((id) => {
    const sk = byId.get(id);
    return sk ? [sk] : [];
  });
  const linked = new Set(enabledIds);
  const unlinked = skills
    .filter((sk) => !linked.has(sk.id))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { enabled, unlinked };
}

/** Case-insensitive match on name + description; a blank query keeps everything. */
export function filterSkills<T extends Pick<Skill, "name" | "description">>(
  skills: readonly T[],
  query: string,
): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...skills];
  return skills.filter(
    (sk) => sk.name.toLowerCase().includes(q) || sk.description.toLowerCase().includes(q),
  );
}
