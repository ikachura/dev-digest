"use client";

import { useTranslations } from "next-intl";
import { errorCode, knownErrorKey } from "./helpers";

/**
 * Turns a failed skills request (or a local error code) into a user-facing message:
 * a known code → our i18n string; anything else → the server's own message.
 */
export function useSkillErrorMessage(): (err: unknown) => string {
  const t = useTranslations("skills");
  return (err) => {
    const key = knownErrorKey(typeof err === "string" ? err : errorCode(err));
    if (key) return t(`errors.${key}`);
    if (err instanceof Error && err.message) return err.message;
    return t("errors.generic");
  };
}
