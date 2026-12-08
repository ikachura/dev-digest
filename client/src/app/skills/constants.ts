import type { IconName } from "@devdigest/ui";

/** `?skill=new` opens the editor in create mode. */
export const NEW_SKILL_ID = "new";

export type SkillTab = "config" | "preview" | "versions";

/** Editor tabs; `labelKey` resolves under the `skills` namespace. Versions only for saved skills. */
export const SKILL_TABS: readonly { key: SkillTab; labelKey: string; icon: IconName }[] = [
  { key: "config", labelKey: "editor.tabs.config", icon: "Settings" },
  { key: "preview", labelKey: "editor.tabs.preview", icon: "Eye" },
  { key: "versions", labelKey: "editor.tabs.versions", icon: "History" },
];

/** Import size limit (decoded), mirrors SkillImportRequest on the server. */
export const MAX_IMPORT_BYTES = 1024 * 1024;

/** API error codes that have their own message under `skills.errors`. */
export const KNOWN_ERROR_CODES = [
  "skill_name_taken",
  "no_skill_markdown",
  "not_text",
  "unsupported_file",
  "file_too_large",
  "archive_too_large",
  "invalid_base64",
  "empty_skill",
  "invalid_archive",
  "unsupported_archive",
  "encrypted_archive",
  "read_failed",
] as const;
