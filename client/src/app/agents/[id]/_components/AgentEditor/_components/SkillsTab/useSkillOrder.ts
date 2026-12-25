/* useSkillOrder — the Skills tab's order of linked skills: the shared
   useOrderedIds logic wired to useSetAgentSkills (autosave, rollback) and the
   tab's own texts. Rendering stays in SkillsTab. */
"use client";

import { useTranslations } from "next-intl";
import type { Skill } from "@devdigest/shared";
import { useSetAgentSkills } from "../../../../../../../lib/hooks/agents";
import { useOrderedIds } from "../../../../../../../lib/hooks/useOrderedIds";
import { useToast } from "../../../../../../../lib/toast";
import { REORDER_SAVE_DEBOUNCE_MS } from "./constants";

export function useSkillOrder(agentId: string, savedIds: readonly string[], skills: readonly Skill[]) {
  const t = useTranslations("agents");
  const toast = useToast();
  const { mutate } = useSetAgentSkills(agentId, {
    onError: (err) => toast.error(t("skills.saveError", { message: err.message })),
  });
  const { ids: enabledIds, ...order } = useOrderedIds({
    savedIds,
    onSave: mutate,
    movedMessage: ({ id, position, total }) =>
      t("skills.moved", { name: skills.find((sk) => sk.id === id)?.name ?? id, position, total }),
    debounceMs: REORDER_SAVE_DEBOUNCE_MS,
  });
  return { enabledIds, ...order };
}
