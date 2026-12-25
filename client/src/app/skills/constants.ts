import type { IconName } from "@devdigest/ui";

export type SkillTab = "config" | "context" | "preview" | "versions";

/** Editor tabs; `labelKey` resolves under the `skills` namespace. */
export const SKILL_TABS: readonly { key: SkillTab; labelKey: string; icon: IconName }[] = [
  { key: "config", labelKey: "editor.tabs.config", icon: "Settings" },
  { key: "context", labelKey: "editor.tabs.context", icon: "Folder" },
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
