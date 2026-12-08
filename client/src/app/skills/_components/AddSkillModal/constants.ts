import type { IconName } from "@devdigest/ui";

export type AddSkillTab = "write" | "file" | "url";

/** Same width as the Create agent modal, so the two "add" dialogs match. */
export const ADD_SKILL_MODAL_WIDTH = 620;

/** Tabs of the Add Skill modal; `labelKey` resolves under `skills`. */
export const ADD_SKILL_TABS: readonly { key: AddSkillTab; labelKey: string; icon: IconName }[] = [
  { key: "write", labelKey: "add.tabs.write", icon: "Edit" },
  { key: "file", labelKey: "add.tabs.file", icon: "FileText" },
  { key: "url", labelKey: "add.tabs.url", icon: "Link" },
];

/** Extensions the "From file" tab takes. */
export const IMPORT_EXTS = [".md", ".zip"] as const;
/** `accept` of its file input. */
export const IMPORT_ACCEPT = IMPORT_EXTS.join(",");
