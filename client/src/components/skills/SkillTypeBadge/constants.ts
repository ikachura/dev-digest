import type { SkillType } from "@devdigest/shared";

/** Skill type colours: rubric = blue, convention = green, security = red, custom = grey.
    Shared by the Skills library (/skills) and the agent Skills tab (/agents/:id). */
export const TYPE_COLORS: Record<SkillType, { color: string; bg: string }> = {
  rubric: { color: "var(--info)", bg: "var(--info-bg)" },
  convention: { color: "var(--ok)", bg: "var(--ok-bg)" },
  security: { color: "var(--crit)", bg: "var(--crit-bg)" },
  // Translucent, not --bg-hover: a selected card has that background and the badge would vanish.
  custom: { color: "var(--text-secondary)", bg: "color-mix(in srgb, var(--text-secondary) 14%, transparent)" },
};
