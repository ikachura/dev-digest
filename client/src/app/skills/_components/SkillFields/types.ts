import type { SkillType } from "@devdigest/shared";

/** The editable "interface" of a skill (everything but the body). */
export interface SkillMeta {
  name: string;
  description: string;
  type: SkillType;
}
