/* useOrderedIds — editing logic of a hand-ordered, autosaved list: toggle,
   keyboard/drag reorder and the aria-live announcement (agent Skills tab,
   Context tabs). Rendering stays in the caller.
   - Toggles save at once; reorders are kept as a local draft and saved after a
     short debounce (a pending draft is flushed on unmount, not dropped).
   - Every save passes the full ordered list. `onSave` must be stable and write
     its optimistic result to the cache at once, or the draft drop would flash;
     it also owns "latest list wins" and the rollback on error. */
"use client";

import React from "react";
import { moveItem, toggleId } from "../ordered-list";

/** Drag/keyboard reorders are saved after this quiet period (ms). */
const REORDER_SAVE_DEBOUNCE_MS = 300;

export interface OrderedIdsOptions {
  savedIds: readonly string[];
  /** Saves the full ordered list. Must keep its identity between renders. */
  onSave: (ids: string[]) => void;
  /** Screen-reader text for a finished move; `position` is 1-based. */
  movedMessage: (move: { id: string; position: number; total: number }) => string;
  debounceMs?: number;
}

export function useOrderedIds({
  savedIds,
  onSave,
  movedMessage,
  debounceMs = REORDER_SAVE_DEBOUNCE_MS,
}: OrderedIdsOptions) {
  const [draft, setDraft] = React.useState<readonly string[] | null>(null);
  const [dragId, setDragId] = React.useState<string | null>(null);
  const [announcement, setAnnouncement] = React.useState("");
  const ids = draft ?? savedIds;

  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingIds = React.useRef<readonly string[] | null>(null);
  const dragStartIds = React.useRef<readonly string[] | null>(null);
  const handles = React.useRef(new Map<string, HTMLElement>());
  const focusAfterMove = React.useRef<string | null>(null);

  const commit = React.useCallback(
    (next: readonly string[]) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      pendingIds.current = null;
      onSave([...next]); // writes the cache at once, so dropping the draft can't flash
      setDraft(null);
    },
    [onSave],
  );

  const scheduleSave = (next: readonly string[]) => {
    setDraft(next);
    pendingIds.current = next;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => commit(next), debounceMs);
  };

  // Flush a pending reorder when the list unmounts (tab switch, navigation).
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

  const toggle = (id: string, checked: boolean) => commit(toggleId(ids, id, checked));

  const move = (id: string, delta: number) => {
    const from = ids.indexOf(id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= ids.length) return;
    focusAfterMove.current = id;
    scheduleSave(moveItem(ids, from, to));
    setAnnouncement(movedMessage({ id, position: to + 1, total: ids.length }));
  };

  const registerHandle = (id: string) => (el: HTMLElement | null) => {
    if (el) handles.current.set(id, el);
    else handles.current.delete(id);
  };

  const drag = {
    activeId: dragId,
    start: (id: string) => {
      dragStartIds.current = ids;
      setDragId(id);
    },
    /** Live reorder while hovering another listed row; saved on drag end. */
    over: (overId: string) => {
      if (!dragId || dragId === overId) return;
      const from = ids.indexOf(dragId);
      const to = ids.indexOf(overId);
      if (from < 0 || to < 0) return;
      setDraft(moveItem(ids, from, to));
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
      if (ids.length === start.length && ids.every((x, i) => x === start[i])) return;
      scheduleSave(ids);
      setAnnouncement(movedMessage({ id, position: ids.indexOf(id) + 1, total: ids.length }));
    },
  };

  return { ids, toggle, move, drag, registerHandle, announcement };
}
