// Runtime (zod) values come from the contract file itself: the shared barrel
// re-exports with `.js` specifiers that Next's webpack can't resolve.
import { SkillInput, SkillName } from "@devdigest/shared/contracts/knowledge";
import { ApiError } from "../../lib/api";
import { KNOWN_ERROR_CODES, SKILL_TABS, type SkillTab } from "./constants";

/** `?tab=` value → a valid tab ("config" by default; "versions" only for saved skills). */
export function parseSkillTab(raw: string | null, isNew: boolean): SkillTab {
  const tab = SKILL_TABS.find((t) => t.key === raw)?.key ?? "config";
  return isNew && tab === "versions" ? "config" : tab;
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
export function validateSkillInput(input: { name: string; description: string; type: string; body: string }): {
  valid: boolean;
  nameInvalid: boolean;
} {
  return {
    valid: SkillInput.safeParse(input).success,
    nameInvalid: input.name !== "" && !SkillName.safeParse(input.name).success,
  };
}
