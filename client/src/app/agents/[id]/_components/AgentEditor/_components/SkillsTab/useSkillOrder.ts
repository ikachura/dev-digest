/* useSkillOrder — the Skills tab's editing logic: toggle, keyboard/drag reorder,
   autosave and the aria-live announcement. Rendering stays in SkillsTab.
   - Toggles save at once; reorders are kept as a local draft and saved after a
     short debounce (a pending draft is flushed on unmount, not dropped).
   - Every save sends the full ordered list; useSetAgentSkills makes the latest
     list win and rolls back on error. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { Skill } from "@devdigest/shared";
import { useSetAgentSkills } from "../../../../../../../lib/hooks/agents";
import { useToast } from "../../../../../../../lib/toast";
import { moveItem, toggleSkill } from "./helpers";
import { REORDER_SAVE_DEBOUNCE_MS } from "./constants";

export function useSkillOrder(agentId: string, savedIds: readonly string[], skills: readonly Skill[]) {
  const t = useTranslations("agents");
  const toast = useToast();
  const save = useSetAgentSkills(agentId, {
    onError: (err) => toast.error(t("skills.saveError", { message: err.message })),
  });
  const { mutate } = save;

  const [draft, setDraft] = React.useState<readonly string[] | null>(null);
  const [dragId, setDragId] = React.useState<string | null>(null);
  const [announcement, setAnnouncement] = React.useState("");
  const enabledIds = draft ?? savedIds;

  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingIds = React.useRef<readonly string[] | null>(null);
  const dragStartIds = React.useRef<readonly string[] | null>(null);
  const handles = React.useRef(new Map<string, HTMLElement>());
  const focusAfterMove = React.useRef<string | null>(null);

  const commit = React.useCallback(
    (ids: readonly string[]) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      pendingIds.current = null;
      mutate([...ids]); // writes the cache synchronously, so dropping the draft can't flash
      setDraft(null);
    },
    [mutate],
  );

  const scheduleSave = (ids: readonly string[]) => {
    setDraft(ids);
    pendingIds.current = ids;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => commit(ids), REORDER_SAVE_DEBOUNCE_MS);
  };

  // Flush a pending reorder when the tab unmounts (tab switch, navigation).
  React.useEffect(
    () => () => {
      if (pendingIds.current) commit(pendingIds.current);
    },
    [commit],
  );

  // Moving a row re-inserts its DOM node, which drops focus — put it back.
  React.useLayoutEffect(() => {
    const id = focusAfterMove.current;
    if (!id) return;
    focusAfterMove.current = null;
    const el = handles.current.get(id);
    if (el && document.activeElement !== el) el.focus();
  });

  const nameOf = (id: string) => skills.find((sk) => sk.id === id)?.name ?? id;

  const toggle = (id: string, checked: boolean) => commit(toggleSkill(enabledIds, id, checked));

  const move = (id: string, delta: number) => {
    const from = enabledIds.indexOf(id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= enabledIds.length) return;
    focusAfterMove.current = id;
    scheduleSave(moveItem(enabledIds, from, to));
    setAnnouncement(t("skills.moved", { name: nameOf(id), position: to + 1, total: enabledIds.length }));
  };

  const registerHandle = (id: string) => (el: HTMLElement | null) => {
    if (el) handles.current.set(id, el);
    else handles.current.delete(id);
  };

  const drag = {
    activeId: dragId,
    start: (id: string) => {
      dragStartIds.current = enabledIds;
      setDragId(id);
    },
    /** Live reorder while hovering another enabled row; saved on drag end. */
    over: (overId: string) => {
      if (!dragId || dragId === overId) return;
      const from = enabledIds.indexOf(dragId);
      const to = enabledIds.indexOf(overId);
      if (from < 0 || to < 0) return;
      setDraft(moveItem(enabledIds, from, to));
    },
    end: (cancelled: boolean) => {
      const start = dragStartIds.current;
      const id = dragId;
      dragStartIds.current = null;
      setDragId(null);
      if (cancelled || !start || !id) {
        setDraft(pendingIds.current); // drop the live preview, keep an earlier pending save
        return;
      }
      if (enabledIds.join() === start.join()) return;
      scheduleSave(enabledIds);
      setAnnouncement(
        t("skills.moved", { name: nameOf(id), position: enabledIds.indexOf(id) + 1, total: enabledIds.length }),
      );
    },
  };

  return { enabledIds, toggle, move, drag, registerHandle, announcement };
}
