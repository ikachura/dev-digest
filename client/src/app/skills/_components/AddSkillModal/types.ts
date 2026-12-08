import type { SkillMeta } from "../SkillFields";

/** A skill being written by hand in the Add Skill modal. */
export interface SkillInputDraft extends SkillMeta {
  body: string;
}
