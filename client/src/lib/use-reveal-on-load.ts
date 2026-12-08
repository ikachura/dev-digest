/* useRevealOnLoad — when a page first shows a list with an item already
   selected (deep link, reload, coming back), scroll that item to the top of
   its scrolling list and flash a highlight ring on it. Runs once per mount —
   retried while the list fills in (the item may arrive with a refetch); later
   selections (clicks inside the list) are left alone.
   The item is the element with `data-reveal-id={id}`. */
"use client";

import React from "react";

export const REVEAL_FLASH_CLASS = "dd-reveal-flash";

/** Gap kept above the revealed item, so it does not touch the list's edge. */
const TOP_GAP_PX = 8;

/** Nearest ancestor that scrolls vertically, or null. */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p);
    if ((overflowY === "auto" || overflowY === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

/** Scroll `el` to the top of its scrolling list (as far as the list can scroll),
 *  so the same item always lands in the same place. */
export function revealInList(el: HTMLElement): void {
  const box = scrollParent(el);
  if (box) {
    const offset = el.getBoundingClientRect().top - box.getBoundingClientRect().top;
    box.scrollTop = Math.max(0, box.scrollTop + offset - TOP_GAP_PX);
  }
  el.classList.remove(REVEAL_FLASH_CLASS);
  void el.offsetWidth; // restart the animation
  el.classList.add(REVEAL_FLASH_CLASS);
  el.addEventListener("animationend", () => el.classList.remove(REVEAL_FLASH_CLASS), { once: true });
}

/**
 * @param id      the selected item (null: nothing selected)
 * @param listKey changes whenever the rendered list changes (e.g. its length);
 *                null while it is still loading. The item is looked up again on
 *                each change until it is found once.
 * @param enabled false to skip (e.g. the page remounted for an in-list click)
 */
export function useRevealOnLoad(
  id: string | null | undefined,
  listKey: string | number | null,
  enabled = true,
): void {
  const done = React.useRef(false);
  // Only the selection the page opened with is revealed.
  const initialId = React.useRef(id);
  React.useEffect(() => {
    if (done.current || !enabled || listKey === null) return;
    // Opened with nothing selected, or the user picked another item before the
    // initial one showed up (e.g. a deep link to a deleted skill): the one reveal
    // is used up, so clicks in the list never scroll / flash.
    if (!id || id !== initialId.current) {
      done.current = true;
      return;
    }
    // After layout, so the list already has its final height.
    const frame = requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-reveal-id="${CSS.escape(id)}"]`);
      if (!el || done.current) return;
      done.current = true;
      revealInList(el);
    });
    return () => cancelAnimationFrame(frame);
  }, [id, listKey, enabled]);
}
