import type { Skill, SkillType, SkillVersion, UpdateSkillBody } from "@devdigest/shared";

/** The editable fields of a skill, held as a local draft by the editor. */
export interface SkillDraft {
  name: string;
  description: string;
  type: SkillType;
  body: string;
}

export const EMPTY_DRAFT: SkillDraft = { name: "", description: "", type: "custom", body: "" };

export function toDraft(skill: Skill | null): SkillDraft {
  if (!skill) return EMPTY_DRAFT;
  return { name: skill.name, description: skill.description, type: skill.type, body: skill.body };
}

/** Only the fields that changed — an unchanged body must not be sent (it would not bump anyway). */
export function draftPatch(draft: SkillDraft, base: SkillDraft): UpdateSkillBody {
  const patch: UpdateSkillBody = {};
  (Object.keys(draft) as (keyof SkillDraft)[]).forEach((k) => {
    if (draft[k] !== base[k]) Object.assign(patch, { [k]: draft[k] });
  });
  return patch;
}

export function isDirty(draft: SkillDraft, base: SkillDraft): boolean {
  return Object.keys(draftPatch(draft, base)).length > 0;
}

/** Rough token estimate (≈ chars / 4) — enough to show prompt cost growing. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * True when restoring `v` would change nothing: same body and, where the
 * snapshot recorded them, the same name / description / type.
 */
export function sameAsSkill(
  v: Pick<SkillVersion, "body" | "name" | "description" | "type">,
  skill: Pick<Skill, "body" | "name" | "description" | "type">,
): boolean {
  return (
    v.body === skill.body &&
    (v.name == null || v.name === skill.name) &&
    (v.description == null || v.description === skill.description) &&
    (v.type == null || v.type === skill.type)
  );
}
