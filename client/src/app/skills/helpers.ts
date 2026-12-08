// Runtime (zod) values come from the contract file itself: the shared barrel
// re-exports with `.js` specifiers that Next's webpack can't resolve.
import { SkillInput, SkillName } from "@devdigest/shared/contracts/knowledge";
import { ApiError } from "../../lib/api";
import { KNOWN_ERROR_CODES, SKILL_TABS, type SkillTab } from "./constants";

/** `?tab=` value → a valid tab ("config" by default). */
export function parseSkillTab(raw: string | null): SkillTab {
  return SKILL_TABS.find((t) => t.key === raw)?.key ?? "config";
}

/** Message key under `skills.errors` for an error code we know, else null. */
export function knownErrorKey(code: string | undefined): string | null {
  return code && (KNOWN_ERROR_CODES as readonly string[]).includes(code) ? code : null;
}

/** The API error code of a failed request (undefined for non-API errors). */
export function errorCode(err: unknown): string | undefined {
  return err instanceof ApiError ? err.code : undefined;
}

/**
 * Client-side check against the shared contract (the server validates again).
 * `nameInvalid` only once something was typed, so an empty new form shows no error.
 */
export type RequiredSkillField = "name" | "description" | "body";

/** Why a typed skill name is not a valid kebab-case slug (message key under `config.nameProblems`). */
export type SkillNameProblem = "tooLong" | "uppercase" | "chars" | "leadingHyphen" | "trailingHyphen" | "doubleHyphen";

/**
 * The first rule a non-empty name breaks, or null when it is a valid slug.
 * Same rule as the shared `SkillName` (lowercase letters/digits in groups joined
 * by single hyphens, ≤ 64 chars) — this only says WHICH part is wrong.
 */
export function skillNameProblem(name: string): SkillNameProblem | null {
  if (name === "" || SkillName.safeParse(name).success) return null;
  if (name.length > 64) return "tooLong";
  if (/[A-Z]/.test(name)) return "uppercase";
  if (/[^a-z0-9-]/.test(name)) return "chars";
  if (name.startsWith("-")) return "leadingHyphen";
  if (name.endsWith("-")) return "trailingHyphen";
  return "doubleHyphen";
}

export function validateSkillInput(input: { name: string; description: string; type: string; body: string }): {
  valid: boolean;
  nameInvalid: boolean;
  /** Which naming rule is broken (null when the name is valid or still empty). */
  nameProblem: SkillNameProblem | null;
  /** Required fields still empty — shown next to the disabled Save / Create button. */
  missing: RequiredSkillField[];
} {
  const missing: RequiredSkillField[] = [];
  if (input.name.trim() === "") missing.push("name");
  if (input.description.trim() === "") missing.push("description");
  if (input.body.trim() === "") missing.push("body");
  const nameProblem = skillNameProblem(input.name);
  return {
    valid: SkillInput.safeParse(input).success,
    nameInvalid: nameProblem !== null,
    nameProblem,
    missing,
  };
}
